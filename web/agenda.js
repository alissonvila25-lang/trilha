/* Agenda: o horário fixo de cada paciente (semanal ou quinzenal) gera as sessões do mês; desmarcar e sessão extra são exceções.
   Fica em tabelas próprias (agenda_*), fora da config: não vai para o app da paciente nem para a IA. O Financeiro usa a contagem
   de sessões daqui para cobrar quem paga no começo do mês pelas sessões daquele mês.
   Google Agenda, sem login no Google: as sessões vão para lá por um link secreto que o Google assina (função agenda, GET), e os
   compromissos dela no Google aparecem aqui pelo "endereço secreto iCal" que ela cola (a função lê o Google, porque o navegador
   não consegue; o ical.js expande as repetições). */
(function(){
"use strict";
const T=window.Trilha,esc=T.esc;
const hoje0=new Date();
const A={sb:null,pacientes:[],ano:hoje0.getFullYear(),mes:hoje0.getMonth(),aba:"mes",horarios:{},excecoes:[],
  carregado:false,erro:false,semTabela:false,pedido:0,busy:false,sel:null,
  cfg:{},semCfg:false,gcal:null,gErro:null,gCarregando:false,gPedido:0,confirmaLink:false,
  sugFora:new Set(), // sugestões do Google que ela desmarcou (não cadastrar)
  fin:{lanc:[],modos:{}}, // Financeiro: para mostrar na sessão se está paga
  bloq:[],semBloq:false,selBloq:null, // horários bloqueados (supervisão, almoço, folga…)
  notas:{}, // "Para retomar": a última nota de cada paciente, buscada ao abrir a sessão
  dono:null,secretaria:false,uid:null,equipe:null,equipeErro:false, // secretária: trabalha na agenda da psicóloga (dono); a psicóloga cadastra a equipe
  vista:"semana",dia:null}; // Calendário: semana (com os horários), dia ou mês; o dia à vista (a semana é a dele)
const VISTA_KEY="organizer-agenda-vista";
try{const v=localStorage.getItem(VISTA_KEY);A.vista=v==="semana"||v==="dia"||v==="mes"?v:(innerWidth<700?"dia":"semana");}catch(_){A.vista=innerWidth<700?"dia":"semana";}
const ICALJS="https://cdn.jsdelivr.net/npm/ical.js@1.5.0/build/ical.min.js";
const funcao=()=>window.TRILHA_CONFIG.SUPABASE_URL+"/functions/v1/agenda";
const linkSessoes=()=>A.cfg.feed_token?funcao()+"?t="+A.cfg.feed_token:"";
function novoCodigo(){
  const abc="ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789",b=new Uint8Array(32);crypto.getRandomValues(b);
  return [...b].map(x=>abc[x%abc.length]).join("");
}
const SEMANA=["Domingo","Segunda","Terça","Quarta","Quinta","Sexta","Sábado"];
const key=(a,m,d)=>T.todayKey(new Date(a,m,d));
const nomeMes=()=>new Date(A.ano,A.mes,1).toLocaleDateString("pt-BR",{month:"long"});
const ddmm=k=>k.slice(8,10)+"/"+k.slice(5,7);
const dias=(a,b)=>Math.round((T.keyDate(b)-T.keyDate(a))/864e5);
const nomeDe=id=>{const p=A.pacientes.find(x=>x.id===id);return p?p.name:"";};
const pacDe=id=>A.pacientes.find(x=>x.id===id)||null;
const nomeMesDe=k=>T.keyDate(k).toLocaleDateString("pt-BR",{month:"long"});

/* ---------- as contas ---------- */
// as sessões do horário fixo no mês (m de 0 a 11), cada uma com a hora do horário que valia no dia: o de agora, a partir
// da primeira sessão, e os anteriores (quando ela mudou de dia ou de hora), cada um até a véspera do seguinte
function fixasDoMes(h,ano,m){
  const out=[],ult=new Date(ano,m+1,0).getDate();
  T.periodosHorario(h).forEach(p=>{
    const passo=p.frequencia==="quinzenal"?14:7;
    for(let d=1;d<=ult;d++){
      const k=key(ano,m,d),n=dias(p.inicio,k);
      if(n>=0&&n%passo===0&&(!p.ate||k<=p.ate))out.push({data:k,hora:p.hora||""});
    }
  });
  return out.sort((a,b)=>a.data<b.data?-1:1);
}
const datasFixas=(h,ano,m)=>fixasDoMes(h,ano,m).map(x=>x.data);
// as sessões do mês de uma lista de horários: tira as desmarcadas, põe as extras
function sessoesDoMes(horarios,excecoes,ano,m){
  const a=key(ano,m,1),b=key(ano,m+1,0),no=x=>x.data>=a&&x.data<=b,out=[];
  const desm=new Set(excecoes.filter(x=>x.tipo==="desmarcada").map(x=>x.patient_id+"|"+x.data));
  Object.values(horarios).forEach(h=>fixasDoMes(h,ano,m).forEach(({data,hora})=>{
    out.push({patient_id:h.patient_id,data,hora,tipo:"fixa",desmarcada:desm.has(h.patient_id+"|"+data)});
  }));
  excecoes.filter(x=>x.tipo==="extra"&&no(x)).forEach(x=>out.push({patient_id:x.patient_id,data:x.data,hora:x.hora||"",tipo:"extra",id:x.id}));
  return out.sort((x,y)=>x.data<y.data?-1:x.data>y.data?1:x.hora<y.hora?-1:x.hora>y.hora?1:0);
}
// as sessões (sem as desmarcadas) de um horário entre duas datas, mês a mês
function sessoesEntre(horario,excecoes,de,ate){
  if(!de||!ate||de>ate)return [];
  let a=Number(de.slice(0,4)),m=Number(de.slice(5,7))-1;const out=[];
  for(let g=0;g<240&&key(a,m,1)<=ate;g++){
    out.push(...sessoesDoMes(horario?{x:horario}:{},excecoes,a,m).filter(s=>!s.desmarcada&&s.data>=de&&s.data<=ate));
    m++;if(m>11){m=0;a++;}
  }
  return out;
}
/* Pacotes: cada sessão, a partir da data do pacote, desconta do pacote mais antigo que ainda tem sessões.
   Devolve os pacotes com quantas já foram usadas (até "ate") e cada sessão com o pacote dela (null = fora de pacote). */
function usoPacotes(pacotes,horario,excecoes,ate){
  const ps=(pacotes||[]).filter(p=>Number(p.sessoes)>0).map(p=>({...p,usadas:0})).sort((x,y)=>x.data<y.data?-1:x.data>y.data?1:String(x.id||"").localeCompare(String(y.id||"")));
  if(!ps.length)return {pacotes:[],sessoes:[]};
  const sessoes=sessoesEntre(horario,excecoes,ps[0].data,ate).map(s=>{
    const p=ps.find(q=>q.data<=s.data&&q.usadas<Number(q.sessoes));
    if(!p)return {...s,pacote:null};
    p.usadas++;return {...s,pacote:p,n:p.usadas};
  });
  return {pacotes:ps,sessoes};
}
// quantas sessões a paciente tem no mês (para o Financeiro); null se ela não tem horário na agenda
function contar(horario,excecoes,ano,m){
  if(!horario)return null;
  return sessoesDoMes({x:horario},excecoes.filter(e=>e.patient_id===horario.patient_id),ano,m).filter(s=>!s.desmarcada).length;
}

/* ---------- dados ---------- */
async function pedir(q){const {data,error}=await q;if(error)throw error;return data||[];}
async function carregar(){
  const pedido=++A.pedido;
  try{
    const [hs,ex]=await Promise.all([
      T.lerHorarios(A.sb),
      pedir(A.sb.from("agenda_excecoes").select("id,patient_id,data,tipo,hora"))
    ]);
    if(pedido!==A.pedido)return;
    const ativas=new Set(A.pacientes.map(p=>p.id));
    A.horarios=Object.fromEntries(hs.filter(h=>ativas.has(h.patient_id)).map(h=>[h.patient_id,{...h,hora:String(h.hora||"").slice(0,5)}]));
    A.excecoes=ex.filter(x=>ativas.has(x.patient_id)).map(x=>({...x,hora:String(x.hora||"").slice(0,5)}));
    A.erro=false;A.semTabela=false;A.carregado=true;
    // a configuração do Google é à parte: banco sem a tabela ainda não impede a agenda
    // a secretária não usa o Google da psicóloga (o link e o endereço secreto são dela)
    if(A.secretaria){A.cfg={};A.semCfg=false;}
    else try{const c=await pedir(A.sb.from("agenda_config").select("feed_token,duracao,google_url"));A.cfg=c[0]||{};A.semCfg=false;}catch(_){A.cfg={};A.semCfg=true;}
    try{const b=await pedir(A.sb.from("agenda_bloqueios").select("id,data,hora_ini,hora_fim,motivo,semanal"));A.bloq=b.map(x=>({...x,hora_ini:String(x.hora_ini||"").slice(0,5),hora_fim:String(x.hora_fim||"").slice(0,5)}));A.semBloq=false;}catch(_){A.bloq=[];A.semBloq=true;}
    try{
      const [ls,ms]=await Promise.all([pedir(A.sb.from("fin_lancamentos").select("id,patient_id,tipo,data,pago_em,sessoes").neq("tipo","despesa")),pedir(A.sb.from("fin_pacientes").select("patient_id,modo"))]);
      A.fin={lanc:ls,modos:Object.fromEntries(ms.map(m=>[m.patient_id,m.modo]))};
    }catch(_){A.fin={lanc:[],modos:{}};}
    if(pedido!==A.pedido)return;
    if(A.cfg.google_url&&!A.gcal&&!A.gCarregando)lerGoogle();
  }catch(e){
    if(pedido!==A.pedido)return;
    A.semTabela=e&&(e.code==="42P01"||e.code==="PGRST205"||/agenda_|schema cache|does not exist/.test(e.message||""));
    A.erro=true;
  }
  pintar();
}
async function gravar(q,okMsg){
  if(A.busy)return false;
  A.busy=true;let error;
  try{({error}=await q);}catch(x){error=x;}
  A.busy=false;
  if(error){T.toast("Não consegui salvar. Confira a internet e tente de novo.");return false;}
  if(okMsg)T.toast(okMsg);
  await carregar();
  return true;
}

/* ---------- compromissos do Google ---------- */
let icalPronto=null;
function carregaIcal(){
  if(window.ICAL)return Promise.resolve(window.ICAL);
  if(!icalPronto)icalPronto=new Promise((res,rej)=>{const sc=document.createElement("script");sc.src=ICALJS;sc.onload=()=>res(window.ICAL);sc.onerror=()=>{icalPronto=null;rej(new Error("ical"));};document.head.appendChild(sc);});
  return icalPronto;
}
const G_ERROS={"sem-endereco":"Cole o endereço secreto da sua agenda do Google.","endereco":"Esse endereço não é o endereço secreto no formato iCal do Google. Copie de novo.",
  "google-404":"O Google não reconheceu o endereço. Ele muda se você redefinir o endereço secreto: copie o novo.","grande":"A agenda do Google é grande demais para ler aqui.",
  "login":"Sua sessão expirou. Saia e entre de novo."};
async function lerGoogle(){
  const pedido=++A.gPedido;A.gCarregando=true;A.gErro=null;pintar();
  try{
    const ICAL=await carregaIcal();
    const {data}=await A.sb.auth.getSession(),tok=data&&data.session&&data.session.access_token;
    const r=await fetch(funcao(),{method:"POST",headers:{authorization:"Bearer "+tok,apikey:window.TRILHA_CONFIG.SUPABASE_ANON_KEY,"content-type":"application/json"},body:"{}"});
    if(!r.ok){let j={};try{j=await r.json();}catch(_){}throw new Error(j.erro||"google");}
    const comp=new ICAL.Component(ICAL.parse(await r.text()));
    comp.getAllSubcomponents("vtimezone").forEach(tz=>{try{ICAL.TimezoneService.register(tz);}catch(_){}});
    const evs=comp.getAllSubcomponents("vevent").map(v=>new ICAL.Event(v));
    // as alterações de um dia de um evento repetido entram no evento principal
    const base=evs.filter(e=>!e.isRecurrenceException()),porUid={};base.forEach(e=>{porUid[e.uid]=e;});
    evs.filter(e=>e.isRecurrenceException()).forEach(e=>{const b=porUid[e.uid];if(b)b.relateException(e);else base.push(e);});
    if(pedido!==A.gPedido)return;
    A.gcal=base;
  }catch(e){
    if(pedido!==A.gPedido)return;
    A.gcal=null;A.gErro=G_ERROS[e&&e.message]||"Não consegui ler a sua agenda do Google agora. Confira a internet e tente de novo.";
  }
  A.gCarregando=false;pintar();
}
const hm=d=>String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");
// os compromissos do Google no mês: {data,hora,titulo}; os de dia inteiro aparecem em cada dia
const googleDoMes=(ano,m)=>googleEntre(new Date(ano,m,1),new Date(ano,m+1,1));
function googleEntre(ini,fim){
  if(!A.gcal)return [];
  const out=[];
  const cancelado=it=>String(it.component.getFirstPropertyValue("status")||"").toUpperCase()==="CANCELLED";
  const poe=(it,st,en)=>{
    if(cancelado(it))return;
    const titulo=it.summary||"(sem título)";
    if(st.isDate){
      for(let d=st.toJSDate(),e=en.toJSDate();d<e&&d<fim;d=new Date(d.getFullYear(),d.getMonth(),d.getDate()+1))
        if(d>=ini)out.push({data:T.todayKey(d),hora:"",titulo});
      return;
    }
    const d=st.toJSDate();if(d>=ini&&d<fim)out.push({data:T.todayKey(d),hora:hm(d),titulo});
  };
  for(const ev of A.gcal){
    try{
      if(!ev.isRecurring()){if(ev.startDate)poe(ev,ev.startDate,ev.endDate||ev.startDate);continue;}
      const it=ev.iterator();let t,n=0;
      while((t=it.next())&&n++<5000){
        if(t.toJSDate()>=fim)break;
        const det=ev.getOccurrenceDetails(t);
        if(det.endDate.toJSDate()<=ini&&!(det.startDate.isDate&&det.startDate.toJSDate()>=ini))continue;
        poe(det.item,det.startDate,det.endDate);
      }
    }catch(_){}
  }
  return out.sort((x,y)=>x.data<y.data?-1:x.data>y.data?1:x.hora<y.hora?-1:x.hora>y.hora?1:0);
}

/* ---------- a mesma sessão no Google e aqui ----------
   Muitas já marcam as sessões no Google com o nome da paciente. Um compromisso do Google cujo título tem o nome de uma paciente
   (completo, nome e sobrenome, ou só o primeiro nome se nenhuma outra paciente tiver o mesmo) e que cai no mesmo dia, perto da hora
   da sessão daqui, é a mesma sessão: aparece uma vez só. */
const casaPaciente=titulo=>T.casaNome(titulo,A.pacientes);
const minutos=h=>{const [a,b]=String(h||"").split(":").map(Number);return a*60+(b||0);};
const perto=(a,b)=>!a||!b||Math.abs(minutos(a)-minutos(b))<=90;
// junta os compromissos do Google às sessões do dia: a sessão ganha a marca "também no Google" e o compromisso some
function juntar(lista,gs){
  gs.forEach(g=>{g.pid=casaPaciente(g.titulo);});
  lista.forEach(s=>{
    if(s.desmarcada)return;
    const g=gs.find(x=>!x.junto&&x.pid===s.patient_id&&perto(x.hora,s.hora));
    if(g){g.junto=true;s.noGoogle=true;}
  });
  return gs.filter(g=>!g.junto);
}
/* Horário fixo das pacientes que ainda não estão em Horários fixos, achado na agenda do Google: o mesmo dia da semana e a
   mesma hora, de 7 em 7 (semanal) ou de 14 em 14 dias (quinzenal), nas 6 semanas para trás e para frente. */
function sugestoesGoogle(){
  if(!A.gcal)return [];
  const h=new Date(),ini=new Date(h.getFullYear(),h.getMonth(),h.getDate()-42),fim=new Date(h.getFullYear(),h.getMonth(),h.getDate()+43);
  const por={};
  googleEntre(ini,fim).forEach(g=>{
    if(!g.hora)return;const pid=casaPaciente(g.titulo);if(!pid||A.horarios[pid])return;
    const k=pid+"|"+T.keyDate(g.data).getDay()+"|"+g.hora;(por[k]=por[k]||new Set()).add(g.data);
  });
  const mes1=key(h.getFullYear(),h.getMonth(),1),melhor={};
  Object.entries(por).forEach(([k,set])=>{
    const [pid,,hora]=k.split("|"),datas=[...set].sort();if(datas.length<2)return;
    const difs=datas.slice(1).map((d,i)=>dias(datas[i],d));if(!difs.every(x=>x%7===0))return;
    const frequencia=difs.every(x=>x%14===0)?"quinzenal":"semanal";
    const s={patient_id:pid,frequencia,hora,inicio:datas.find(d=>d>=mes1)||datas[datas.length-1],n:datas.length};
    if(!melhor[pid]||s.n>melhor[pid].n)melhor[pid]=s;
  });
  return Object.values(melhor).sort((a,b)=>nomeDe(a.patient_id).localeCompare(nomeDe(b.patient_id),"pt-BR"));
}
function sugestoesHTML(lista){
  if(!lista.length)return "";
  return '<div class="ag-sug"><h4 class="fin-tit">Achei na sua agenda do Google</h4>'+
    '<p class="hint">Estas pacientes ainda não têm horário fixo aqui, mas têm sessões repetidas no Google. Confira e cadastre: depois, a sessão do Google e a daqui aparecem uma vez só.</p>'+
    '<ul class="ag-sug-lista">'+lista.map(x=>'<li><label><input type="checkbox" data-ag-sug="'+esc(x.patient_id)+'"'+(A.sugFora.has(x.patient_id)?"":" checked")+'> '+
      '<b data-pv>'+esc(nomeDe(x.patient_id))+'</b> · '+SEMANA[T.keyDate(x.inicio).getDay()].toLowerCase()+'s às '+esc(x.hora)+' · '+x.frequencia+'</label></li>').join("")+'</ul>'+
    '<div class="btns"><button class="btn cx-small" data-ag="sug-ok"'+(lista.every(x=>A.sugFora.has(x.patient_id))?" disabled":"")+'>Cadastrar os horários marcados</button></div></div>';
}

/* ---------- pagamento da sessão (vem do Financeiro) ---------- */
// por sessão: o lançamento da sessão (ou da falta cobrada) daquele dia; por mês: a mensalidade do mês
function pagamento(s){
  const modo=A.fin.modos[s.patient_id]||"sessao",mes=s.data.slice(0,7);
  if(modo==="pacote"){
    const pk=A.fin.lanc.filter(x=>x.patient_id===s.patient_id&&x.tipo==="pacote");
    if(!pk.length)return {st:"",txt:"Paga por pacote: nenhum pacote lançado no Financeiro"};
    const u=usoPacotes(pk,A.horarios[s.patient_id],A.excecoes.filter(e=>e.patient_id===s.patient_id),s.data);
    if(s.data<u.pacotes[0].data)return {st:"",txt:"Antes do primeiro pacote lançado"};
    const z=u.sessoes.find(x=>x.data===s.data&&x.tipo===s.tipo);
    if(!z||!z.pacote)return {st:"",txt:"Fora de pacote: o pacote acabou. Lance um novo no Financeiro"};
    const p=z.pacote;
    return {st:p.pago_em?"pago":"receber",txt:"Pacote de "+ddmm(p.data)+": sessão "+z.n+" de "+p.sessoes+(p.pago_em?" · pago em "+ddmm(p.pago_em):" · a receber")};
  }
  if(modo==="sessao"){
    const l=A.fin.lanc.find(x=>x.patient_id===s.patient_id&&x.data===s.data&&(x.tipo==="sessao"||x.tipo==="falta"));
    return l?{st:l.pago_em?"pago":"receber",txt:l.pago_em?"Sessão paga em "+ddmm(l.pago_em):"Sessão lançada, a receber"}:{st:"",txt:"Sessão ainda não lançada no Financeiro"};
  }
  const l=A.fin.lanc.find(x=>x.patient_id===s.patient_id&&x.tipo==="mensalidade"&&String(x.data).slice(0,7)===mes);
  const doMes=sessoesDoMes({x:A.horarios[s.patient_id]||{}},A.excecoes.filter(e=>e.patient_id===s.patient_id),Number(mes.slice(0,4)),Number(mes.slice(5,7))-1).filter(z=>!z.desmarcada);
  const i=doMes.findIndex(z=>z.data===s.data&&z.tipo===s.tipo),pos=i>=0?" · sessão "+(i+1)+" de "+doMes.length+" do mês":"";
  return l?{st:l.pago_em?"pago":"receber",txt:"Mensalidade de "+nomeMesDe(s.data)+(l.pago_em?" paga em "+ddmm(l.pago_em):" a receber")+pos}:{st:"",txt:"Mensalidade de "+nomeMesDe(s.data)+" ainda não lançada"+pos};
}
/* ---------- pedir confirmação pelo WhatsApp: abre a conversa com a mensagem pronta (não envia sozinho) ---------- */
function waConfirmar(s){
  const p=pacDe(s.patient_id),nome=(p&&p.name||"").trim().split(/\s+/)[0]||"",hoje=T.todayKey();
  const quando=s.data===hoje?"hoje":s.data===T.shiftKey(hoje,1)?"amanhã":"na "+SEMANA[T.keyDate(s.data).getDay()].toLowerCase()+", dia "+ddmm(s.data);
  const txt="Oi"+(nome?", "+nome:"")+"! Passando para confirmar nossa sessão "+quando+(s.hora?", às "+s.hora:"")+". Pode ser?";
  let tel=String(p&&p.telefone||"").replace(/\D/g,"");if(tel.length===10||tel.length===11)tel="55"+tel;
  return "https://wa.me/"+(tel||"")+"?text="+encodeURIComponent(txt);
}
/* ---------- horários bloqueados ---------- */
const bloqDoDia=k=>A.bloq.filter(b=>b.data===k||(b.semanal&&k>b.data&&dias(b.data,k)%7===0)).sort((a,b)=>(a.hora_ini||"").localeCompare(b.hora_ini||""));
const bloqHora=b=>b.hora_ini?(b.hora_ini+(b.hora_fim?"–"+b.hora_fim:"")):"dia todo";
function bloqChip(b,k){
  const sel=A.selBloq&&A.selBloq.id===b.id&&A.selBloq.data===k;
  return '<button class="ag-bloq" data-ag="bloq-sel" data-id="'+esc(b.id)+'" data-d="'+k+'" aria-pressed="'+!!sel+'"><span class="ag-hora">'+esc(bloqHora(b))+'</span> '+esc(b.motivo||"Bloqueado")+'</button>';
}
/* ---------- para retomar: o que ficou da última nota (busca ao abrir a sessão) ---------- */
async function carregaNota(pid){
  if(A.notas[pid])return;A.notas[pid]={status:"carregando"};
  let r;try{r=await A.sb.from("case_notes").select("data").eq("patient_id",pid);}catch(e){r={error:e};}
  if(r.error){A.notas[pid]={status:"erro"};pintar();return;}
  const itens=((((r.data||[])[0]||{}).data||{}).notas||{}).itens;
  A.notas[pid]={status:"ok",itens:Array.isArray(itens)?itens.filter(n=>n&&typeof n==="object"):[]};pintar();
}
function retomarHTML(s){
  if(A.secretaria)return ""; // as notas são só da psicóloga
  const n=A.notas[s.patient_id];
  if(!n||n.status==="carregando")return '<p class="hint ag-retomar" data-carregando>Buscando a última nota…</p>';
  if(n.status==="erro")return "";
  const str=x=>String(x==null?"":x).trim();
  // a última nota antes desta sessão (com data); a que tiver "para a próxima" vale mais
  const ant=n.itens.filter(x=>str(x.data)&&x.data<s.data).sort((a,b)=>b.data.localeCompare(a.data))[0];
  if(!ant)return '<p class="hint ag-retomar">Nenhuma nota de sessão anterior.</p>';
  const prox=str(ant.proxima),txt=str(ant.texto),curto=t=>t.length>280?t.slice(0,280).replace(/\s+\S*$/,"")+"…":t;
  return '<div class="ag-retomar"><b>Para retomar</b> <span class="muted">· nota de '+ddmm(ant.data)+'</span>'+
    (prox?'<p data-pv><span class="muted">Ficou para esta sessão:</span> '+esc(curto(prox))+'</p>':'')+
    (txt?'<p data-pv'+(prox?' class="muted"':'')+'>'+esc(curto(txt))+'</p>':'')+(prox||txt?'':'<p class="hint">A nota está vazia.</p>')+'</div>';
}

/* ---------- Secretária: a psicóloga cadastra o e-mail; quem administra o Organizer cria a conta ---------- */
async function carregaEquipe(){
  try{
    if(!A.uid){const {data}=await A.sb.auth.getUser();A.uid=data&&data.user&&data.user.id||null;}
    const r=await pedir(A.sb.from("equipe").select("owner,email,created_at"));
    A.equipe=r.filter(x=>x.owner===A.uid);A.equipeErro=false;
  }catch(e){A.equipe=[];A.equipeErro=e&&(e.code==="42P01"||e.code==="PGRST205"||/equipe|schema cache|does not exist/.test(e.message||""))?"tabela":"rede";}
  pintar();
}
function equipeHTML(){
  if(A.equipe===null){carregaEquipe();return '<p class="hint" data-carregando>Carregando…</p>';}
  if(A.equipeErro==="tabela")return '<p class="hint">Falta preparar o banco de dados: rode o arquivo supabase/schema.sql no SQL Editor do Supabase e abra esta tela de novo.</p>';
  return '<p class="hint">A secretária entra com o e-mail dela e vê <b>só a Agenda e o Financeiro</b>: nomes e celular das pacientes, horários, bloqueios e pagamentos. Ela <b>nunca</b> vê a ficha, as notas, o prontuário, as escalas nem o que a paciente registra no app.</p>'+
    (A.equipe.length?'<ul class="ag-equipe">'+A.equipe.map(x=>'<li><span>'+esc(x.email)+'</span><button class="btn ghost cx-small" data-ag="equipe-tirar" data-arg="'+esc(x.email)+'">Tirar o acesso</button></li>').join("")+'</ul>':'<p class="hint">Nenhuma secretária cadastrada.</p>')+
    '<form class="fin-form" id="ag-form-equipe"><h4>Cadastrar secretária</h4><div class="fin-campos"><label class="fin-largo">E-mail dela<input type="email" id="ag-eq-email" required maxlength="254" autocomplete="off" placeholder="nome@exemplo.com"></label></div>'+
    '<p class="hint">Depois de cadastrar, peça ao suporte do Organizer para criar o acesso dela com este mesmo e-mail. Tirar o acesso vale na hora.</p>'+
    '<div class="btns"><button class="btn" type="submit">Cadastrar</button></div></form>';
}

/* ---------- tela ---------- */
function chipHTML(s){
  const nome=nomeDe(s.patient_id),sel=A.sel&&A.sel.patient_id===s.patient_id&&A.sel.data===s.data&&A.sel.tipo===s.tipo,pg=pagamento(s);
  return '<button class="ag-sessao'+(s.desmarcada?" desmarcada":"")+(s.tipo==="extra"?" extra":"")+'" data-ag="sel" data-p="'+esc(s.patient_id)+'" data-d="'+s.data+'" data-t="'+s.tipo+'" aria-pressed="'+!!sel+'">'+
    (s.hora?'<span class="ag-hora">'+esc(s.hora)+'</span> ':'')+'<span data-pv>'+esc(nome)+'</span>'+(s.noGoogle?'<span class="ag-g-tem" title="Também está na sua agenda do Google">G</span>':'')+
    (!s.desmarcada&&pg.st?'<span class="ag-pg '+pg.st+'" title="'+esc(pg.txt)+'"><span class="sr-txt">'+(pg.st==="pago"?"paga":"a receber")+'</span></span>':'')+'</button>';
}
/* ---------- Semana e Dia: as sessões numa grade de horários (como no Google Agenda), com a linha do "agora" ----------
   A semana começa na segunda. Sessão sem hora, compromisso do dia todo e bloqueio sem hora ficam numa faixa em cima. */
const HPX=48,DIAS_CURTO=["dom","seg","ter","qua","qui","sex","sáb"];
const segundaDe=k=>{const d=T.keyDate(k);return T.shiftKey(k,-((d.getDay()+6)%7));};
const diaAtual=()=>A.dia||T.todayKey();
const diasVisiveis=()=>A.vista==="dia"?[diaAtual()]:Array.from({length:7},(_,i)=>T.shiftKey(segundaDe(diaAtual()),i));
// as sessões (com as desmarcadas) entre duas datas, de um ou mais meses
function sessoesDe(ini,fim){
  const out=[];let a=Number(ini.slice(0,4)),m=Number(ini.slice(5,7))-1;
  for(let g=0;g<3&&key(a,m,1)<=fim;g++){out.push(...sessoesDoMes(A.horarios,A.excecoes,a,m).filter(s=>s.data>=ini&&s.data<=fim));m++;if(m>11){m=0;a++;}}
  return out;
}
function tituloPeriodo(){
  const ds=diasVisiveis(),f=k=>T.keyDate(k).toLocaleDateString("pt-BR",{day:"numeric",month:"short"}).replace(".","");
  if(A.vista==="mes")return nomeMes()+" de "+A.ano;
  if(A.vista==="dia")return T.keyDate(ds[0]).toLocaleDateString("pt-BR",{weekday:"long",day:"numeric",month:"short"}).replace(".","");
  return f(ds[0])+" – "+f(ds[6]);
}
function navHTML(){
  if(A.aba!=="mes")return "";
  const passo=A.vista==="mes"?"mes":A.vista==="dia"?"dia":"sem",nome=A.vista==="mes"?"Mês":A.vista==="dia"?"Dia":"Semana";
  const noHoje=A.vista==="mes"?A.ano===hoje0.getFullYear()&&A.mes===hoje0.getMonth():diasVisiveis().includes(T.todayKey());
  return '<div class="ag-ctl"><button class="icon-btn ag-nav" data-ag="'+passo+'" data-arg="-1" aria-label="'+nome+' anterior">‹</button><b class="ag-tit" aria-live="polite">'+esc(tituloPeriodo())+'</b>'+
    '<button class="icon-btn ag-nav" data-ag="'+passo+'" data-arg="1" aria-label="'+(nome==="Semana"?"Próxima semana":"Próximo "+nome.toLowerCase())+'">›</button>'+
    (noHoje?'':'<button class="btn ghost cx-small" data-ag="ir-hoje">Hoje</button>')+'</div>';
}
function vistaHTML(){
  return '<div class="ag-barra"><div class="seg" role="group" aria-label="Ver por">'+[["semana","Semana"],["dia","Dia"],["mes","Mês"]].map(([k,l])=>
    '<button type="button" data-ag="vista" data-arg="'+k+'" aria-pressed="'+(A.vista===k)+'">'+l+'</button>').join("")+'</div>'+
    (Object.keys(A.horarios).length||A.excecoes.length?'<p class="hint ag-leg"><span class="ag-pg pago"></span> paga <span class="ag-pg receber"></span> a receber'+(A.bloq.length?' <span class="ag-bloq-leg"></span> bloqueado':'')+(A.cfg.google_url?' <span class="ag-g-leg"></span> Google':'')+'</p>':'')+'</div>';
}
// lugar de cada compromisso na coluna: os que se sobrepõem ficam lado a lado
function faixas(evs){
  const fim=[];evs.sort((a,b)=>a.ini-b.ini||b.fim-a.fim).forEach(e=>{let i=fim.findIndex(f=>f<=e.ini);if(i<0){i=fim.length;fim.push(0);}fim[i]=e.fim;e.lane=i;});
  evs.forEach(e=>{e.lanes=Math.max(1,...evs.filter(o=>o.ini<e.fim&&e.ini<o.fim).map(o=>o.lane+1));});
  return evs;
}
function semanaHTML(){
  const ds=diasVisiveis(),hoje=T.todayKey(),dur=Number(A.cfg.duracao)||50,ss=sessoesDe(ds[0],ds[ds.length-1]);
  const gs=A.gcal?googleEntre(T.keyDate(ds[0]),T.keyDate(T.shiftKey(ds[ds.length-1],1))):[];
  const porDia=Object.fromEntries(ds.map(k=>{
    const lista=ss.filter(s=>s.data===k),g=juntar(lista,gs.filter(x=>x.data===k)),bl=bloqDoDia(k);
    const comHora=[...lista.filter(s=>s.hora).map(s=>({t:"s",s,ini:minutos(s.hora),fim:minutos(s.hora)+dur})),
      ...g.filter(x=>x.hora).map(x=>({t:"g",g:x,ini:minutos(x.hora),fim:minutos(x.hora)+60})),
      ...bl.filter(b=>b.hora_ini).map(b=>({t:"b",b,ini:minutos(b.hora_ini),fim:b.hora_fim?minutos(b.hora_fim):minutos(b.hora_ini)+60}))];
    const semHora=[...bl.filter(b=>!b.hora_ini).map(b=>({t:"b",b})),...lista.filter(s=>!s.hora).map(s=>({t:"s",s})),...g.filter(x=>!x.hora).map(x=>({t:"g",g:x}))];
    return [k,{comHora:faixas(comHora),semHora}];
  }));
  const todos=Object.values(porDia).flatMap(x=>x.comHora);
  const INI=Math.max(0,Math.min(7,...todos.map(e=>Math.floor(e.ini/60)))),FIM=Math.min(24,Math.max(21,...todos.map(e=>Math.ceil(e.fim/60))));
  const topo=Math.max(...Object.values(porDia).map(x=>x.semHora.length));
  const agora=new Date(),nAgora=agora.getHours()*60+agora.getMinutes();
  const bloco=(e,k)=>{
    const st='top:'+((e.ini-INI*60)/60*HPX)+'px;height:'+Math.max(24,(e.fim-e.ini)/60*HPX-3)+'px;left:calc('+(e.lane/e.lanes*100)+'% + 3px);width:calc('+(100/e.lanes)+'% - 6px)';
    const curto=e.fim-e.ini<45?" curto":"";
    if(e.t==="s"){const s=e.s,sel=A.sel&&A.sel.patient_id===s.patient_id&&A.sel.data===s.data&&A.sel.tipo===s.tipo,pg=pagamento(s);
      return '<button class="ag-ev s'+curto+(s.desmarcada?" desmarcada":"")+(s.tipo==="extra"?" extra":"")+'" style="'+st+'" data-ag="sel" data-p="'+esc(s.patient_id)+'" data-d="'+s.data+'" data-t="'+s.tipo+'" aria-pressed="'+!!sel+'">'+
        '<span class="ag-hora num">'+esc(s.hora)+(!s.desmarcada&&pg.st?' <span class="ag-pg '+pg.st+'" title="'+esc(pg.txt)+'"></span>':'')+(s.noGoogle?' <span class="ag-g-tem" title="Também está na sua agenda do Google">G</span>':'')+'</span><b data-pv>'+esc(nomeDe(s.patient_id))+'</b>'+(s.desmarcada?'<i>desmarcada</i>':s.tipo==="extra"?'<i>extra</i>':'')+'</button>';}
    if(e.t==="b"){const sel=A.selBloq&&A.selBloq.id===e.b.id&&A.selBloq.data===k;
      return '<button class="ag-ev b'+curto+'" style="'+st+'" data-ag="bloq-sel" data-id="'+esc(e.b.id)+'" data-d="'+k+'" aria-pressed="'+!!sel+'"><span class="ag-hora num">'+esc(bloqHora(e.b))+'</span><b>'+esc(e.b.motivo||"Bloqueado")+'</b></button>';}
    return '<span class="ag-ev g'+curto+(e.g.pid?" pac":"")+'" style="'+st+'"'+(e.g.pid?' title="Sessão só na agenda do Google"':'')+'><span class="ag-hora num">'+esc(e.g.hora)+'</span><b data-pv>'+esc(e.g.titulo)+'</b></span>';
  };
  const linhaDia=(x,k)=>x.t==="b"?'<button class="ag-dia-todo b" data-ag="bloq-sel" data-id="'+esc(x.b.id)+'" data-d="'+k+'">'+esc(x.b.motivo||"Bloqueado")+' · dia todo</button>'
    :x.t==="s"?'<button class="ag-dia-todo s'+(x.s.desmarcada?" desmarcada":"")+'" data-ag="sel" data-p="'+esc(x.s.patient_id)+'" data-d="'+x.s.data+'" data-t="'+x.s.tipo+'"><span data-pv>'+esc(nomeDe(x.s.patient_id))+'</span> · sem hora</button>'
    :'<span class="ag-dia-todo g"><span data-pv>'+esc(x.g.titulo)+'</span></span>';
  const seletor=A.vista==="dia"?'<div class="ag-dias-sel">'+Array.from({length:7},(_,i)=>T.shiftKey(segundaDe(diaAtual()),i)).map(k=>{const n=sessoesDe(k,k).filter(s=>!s.desmarcada).length;
    return '<button data-ag="ir-dia" data-arg="'+k+'" aria-pressed="'+(k===diaAtual())+'" class="'+(k===hoje?"hoje":"")+'"><span>'+DIAS_CURTO[T.keyDate(k).getDay()]+'</span><b class="num">'+T.keyDate(k).getDate()+'</b><i class="sem-n">'+Array.from({length:Math.min(n,5)},()=>'<em></em>').join("")+'</i></button>';}).join("")+'</div>':'';
  return seletor+'<div class="ag-sem-box"><div class="ag-semana'+(A.vista==="dia"?" um":"")+'" style="--cols:'+ds.length+'">'+
    '<div class="ag-horas"><div class="ag-col-cab"></div>'+(topo?'<div class="ag-dia-faixa" style="height:'+(topo*26+6)+'px"></div>':'')+
      Array.from({length:FIM-INI},(_,h)=>'<span style="height:'+HPX+'px" class="num">'+String(INI+h).padStart(2,"0")+':00</span>').join("")+'</div>'+
    ds.map(k=>{const d=T.keyDate(k),x=porDia[k];
      return '<div class="ag-col'+(k===hoje?" hoje":"")+'"><div class="ag-col-cab"><span>'+DIAS_CURTO[d.getDay()]+'</span><b class="num">'+d.getDate()+'</b></div>'+
        (topo?'<div class="ag-dia-faixa" style="height:'+(topo*26+6)+'px">'+x.semHora.map(y=>linhaDia(y,k)).join("")+'</div>':'')+
        '<div class="ag-col-corpo" style="height:'+(FIM-INI)*HPX+'px;background-size:100% '+HPX+'px">'+x.comHora.map(e=>bloco(e,k)).join("")+
        (k===hoje&&nAgora>=INI*60&&nAgora<FIM*60?'<span class="ag-agora" style="top:'+((nAgora-INI*60)/60*HPX)+'px" aria-hidden="true"></span>':'')+'</div></div>';
    }).join("")+'</div></div>';
}
function mesHTML(){
  const ss=sessoesDoMes(A.horarios,A.excecoes,A.ano,A.mes),ini=new Date(A.ano,A.mes,1).getDay(),ult=new Date(A.ano,A.mes+1,0).getDate(),hoje=T.todayKey();
  const porDia={},gDia={};ss.forEach(s=>{(porDia[s.data]=porDia[s.data]||[]).push(s);});
  googleDoMes(A.ano,A.mes).forEach(g=>{(gDia[g.data]=gDia[g.data]||[]).push(g);});
  let juntas=0;Object.keys(gDia).forEach(k=>{const antes=gDia[k].length;gDia[k]=juntar(porDia[k]||[],gDia[k]);juntas+=antes-gDia[k].length;});
  const sug=A.gcal?sugestoesGoogle():[];
  const n=ss.filter(s=>!s.desmarcada).length;
  let cel='';
  for(let i=0;i<ini;i++)cel+='<div class="ag-dia vazio" aria-hidden="true"></div>';
  for(let d=1;d<=ult;d++){
    const k=key(A.ano,A.mes,d),lista=porDia[k]||[],gs=gDia[k]||[];
    const bl=bloqDoDia(k);
    cel+='<div class="ag-dia'+(k===hoje?" hoje":"")+(lista.length||gs.length||bl.length?"":" sem")+'"><span class="ag-num">'+d+'<span class="ag-sem"> · '+SEMANA[new Date(A.ano,A.mes,d).getDay()]+'</span></span>'+bl.map(b=>bloqChip(b,k)).join("")+lista.map(chipHTML).join("")+
      gs.map(g=>'<span class="ag-google'+(g.pid?" pac":"")+'"'+(g.pid?' title="Sessão só na agenda do Google"':'')+'>'+(g.hora?'<span class="ag-hora">'+esc(g.hora)+'</span> ':'')+'<span data-pv>'+esc(g.titulo)+'</span></span>').join("")+'</div>';
  }
  return (Object.keys(A.horarios).length||A.excecoes.length?'<p class="hint">'+(A.vista==="mes"?(n===1?"1 sessão":n+" sessões")+' em '+nomeMes()+'. ':'')+'Toque numa sessão para ver o pagamento, pedir confirmação ou desmarcar.</p>'
      :'<div class="fin-aviso"><span>Cadastre o horário de cada paciente para as sessões aparecerem aqui.</span><button class="btn cx-small" data-ag="aba" data-arg="horarios">Cadastrar horários</button></div>')+
    (A.cfg.google_url?'<p class="hint ag-g-status">'+(A.gCarregando?'Lendo a sua agenda do Google…':A.gErro?esc(A.gErro)+' <button class="linkish" data-ag="g-ler">Tentar de novo</button>':'<span class="ag-g-leg"></span> Em cinza, os compromissos da sua agenda do Google.'+(juntas?' As sessões que também estão lá têm a marca <span class="ag-g-tem">G</span> e aparecem uma vez só.':'')+' <button class="linkish" data-ag="g-ler">Atualizar</button>')+'</p>':'')+
    (sug.length?'<div class="fin-aviso"><span>Achei na sua agenda do Google o horário de '+(sug.length===1?'1 paciente que ainda não está':sug.length+' pacientes que ainda não estão')+' nos Horários fixos.</span><button class="btn cx-small" data-ag="aba" data-arg="horarios">Ver e cadastrar</button></div>':'')+
    selHTML()+bloqSelHTML()+vistaHTML()+
    (A.vista!=="mes"?semanaHTML()+extraHTML()+bloqFormHTML():'')+(A.vista!=="mes"?'':
    '<div class="ag-grade"><div class="ag-cab" aria-hidden="true">'+SEMANA.map(x=>'<span>'+x.slice(0,3)+'</span>').join("")+'</div><div class="ag-dias">'+cel+'</div></div>'+extraHTML()+bloqFormHTML());
}
function selHTML(){
  const s=A.sel;if(!s)return "";
  const titulo='<b data-pv>'+esc(nomeDe(s.patient_id))+'</b> · '+ddmm(s.data)+(s.hora?' às '+esc(s.hora):'');
  const ex=s.tipo==="extra"?A.excecoes.find(x=>x.id===s.id):A.excecoes.find(x=>x.tipo==="desmarcada"&&x.patient_id===s.patient_id&&x.data===s.data);
  const p=pacDe(s.patient_id),futura=!ex&&s.data>=T.todayKey(),pg=pagamento(s);
  return '<div class="ag-sel ag-sel-sessao"><div class="ag-sel-topo"><span>'+titulo+(s.tipo==="extra"?' <span class="muted">· sessão extra</span>':ex?' <span class="muted">· desmarcada</span>':'')+'</span></div>'+
    (ex?'':'<p class="hint ag-pg-txt">'+(pg.st?'<span class="ag-pg '+pg.st+'"></span> ':'')+esc(pg.txt)+'</p>'+retomarHTML(s))+
    '<span class="btns">'+(futura?'<a class="btn cx-small" href="'+esc(waConfirmar(s))+'" target="_blank" rel="noopener">Pedir confirmação no WhatsApp</a>':'')+
    (s.tipo==="extra"?'<button class="btn ghost cx-small" data-ag="apagar-extra">Tirar a sessão extra</button>':ex?'<button class="btn ghost cx-small" data-ag="remarcar">Voltar a marcar</button>':'<button class="btn ghost cx-small" data-ag="desmarcar">Desmarcar esta sessão</button>')+
    '<button class="btn ghost cx-small" data-ag="fechar">Fechar</button></span>'+
    (futura&&!(p&&p.telefone)?'<p class="hint">Sem celular cadastrado: o WhatsApp abre para você escolher o contato. Dá para cadastrar na aba Paciente.</p>':'')+'</div>';
}
function bloqSelHTML(){
  const s=A.selBloq;if(!s)return "";const b=A.bloq.find(x=>x.id===s.id);if(!b)return "";
  return '<div class="ag-sel"><span><b>'+esc(b.motivo||"Horário bloqueado")+'</b> · '+(b.semanal?SEMANA[T.keyDate(b.data).getDay()].toLowerCase()+'s, desde '+ddmm(b.data):ddmm(b.data))+' · '+esc(bloqHora(b))+'</span><span class="btns">'+
    '<button class="btn ghost cx-small" data-ag="bloq-tirar">'+(b.semanal?"Tirar o bloqueio (todas as semanas)":"Tirar o bloqueio")+'</button><button class="btn ghost cx-small" data-ag="fechar">Fechar</button></span></div>';
}
function bloqFormHTML(){
  if(A.semBloq)return '<p class="hint">Para bloquear horários, rode de novo o arquivo supabase/schema.sql no SQL Editor do Supabase.</p>';
  return '<form class="fin-form" id="ag-form-bloq"><h4>Bloquear horário</h4><div class="fin-campos">'+
    '<label>Data<input type="date" id="ag-bl-data" required></label><label>De<input type="time" id="ag-bl-ini"></label><label>Até<input type="time" id="ag-bl-fim"></label>'+
    '<label>Motivo<input type="text" id="ag-bl-motivo" maxlength="60" placeholder="Supervisão, almoço, folga…"></label></div>'+
    '<label class="ag-bl-semanal"><input type="checkbox" id="ag-bl-semanal"> Repetir toda semana</label>'+
    '<p class="hint">Sem horário, bloqueia o dia todo. Fica só aqui: não vai para o Google nem para o app.</p>'+
    '<div class="btns"><button class="btn" type="submit">Bloquear</button></div></form>';
}
function extraHTML(){
  if(!A.pacientes.length)return "";
  return '<form class="fin-form" id="ag-form-extra"><h4>Sessão extra ou remarcada</h4><div class="fin-campos">'+
    '<label>Paciente<select id="ag-ex-pac" required><option value="">Escolha…</option>'+A.pacientes.map(p=>'<option value="'+esc(p.id)+'" data-pv>'+esc(p.name)+'</option>').join("")+'</select></label>'+
    '<label>Data<input type="date" id="ag-ex-data" required></label><label>Hora<input type="time" id="ag-ex-hora"></label></div>'+
    '<p class="hint">Para remarcar: desmarque a sessão no calendário e coloque aqui o dia novo.</p>'+
    '<div class="btns"><button class="btn" type="submit">Adicionar</button></div></form>';
}
/* ---------- editor do horário fixo (na ficha da paciente e em Horários fixos) ----------
   Quem já tem horário escolhe: mudou a partir de uma data (o horário antigo continua valendo para as sessões de antes)
   ou corrigir (estava errado desde o começo). o: {pre: prefixo dos ids, act: "data-act" ou "data-ag", tirar: botão
   "Sem horário fixo"}. */
const fmtCurta=k=>T.keyDate(k).toLocaleDateString("pt-BR",{day:"2-digit",month:"2-digit",year:"2-digit"});
function horEditorHTML(h,o){
  h=h&&h.inicio?h:null;const pre=o.pre,at=o.act,ants=h?T.normAnteriores(h.anteriores):[];
  const modo=h?'<fieldset class="fx-hor-modo"><legend>O que mudou?</legend>'+
      '<label><input type="radio" name="'+pre+'-modo" value="apartir" checked data-hor-modo="'+pre+'"> A paciente passou para outro dia, hora ou frequência <span class="muted">(as sessões de antes continuam como eram)</span></label>'+
      '<label><input type="radio" name="'+pre+'-modo" value="corrigir" data-hor-modo="'+pre+'"> Corrigir: o horário estava cadastrado errado desde o começo</label></fieldset>':'';
  return '<form class="fx-hor" id="'+pre+'-form" data-inicio-atual="'+esc(h?h.inicio:"")+'">'+modo+
    '<label>Frequência<select id="'+pre+'-freq"><option value="semanal"'+(!h||h.frequencia!=="quinzenal"?" selected":"")+'>Semanal (toda semana)</option><option value="quinzenal"'+(h&&h.frequencia==="quinzenal"?" selected":"")+'>Quinzenal (a cada 2 semanas)</option></select></label>'+
    '<label><span id="'+pre+'-inicio-lbl">'+(h?"Primeira sessão no horário novo":"Primeira sessão (dá o dia da semana)")+'</span><input type="date" id="'+pre+'-inicio" value=""'+(h?' min="'+T.shiftKey(h.inicio,1)+'"':'')+' required></label>'+
    '<label>Hora<input type="time" id="'+pre+'-hora" value="'+esc(h?String(h.hora||"").slice(0,5):"")+'"></label>'+
    '<span class="btns"><button class="btn cx-small" type="submit">Salvar</button><button class="btn ghost cx-small" type="button" '+at+'="hor-cancelar">Cancelar</button>'+
      (h&&o.tirar?'<button class="btn ghost cx-small" type="button" '+at+'="hor-tirar">Sem horário fixo</button>':'')+'</span>'+
    (ants.length?'<div class="fx-hor-ant"><span class="eyebrow">Horários anteriores</span><ul>'+ants.map((p,i)=>'<li><span>'+esc(T.horarioTxt(p))+' <span class="muted">· de '+fmtCurta(p.inicio)+' a '+fmtCurta(p.ate)+'</span></span>'+
      '<button type="button" class="linkish" '+at+'="hor-ant-apagar" data-arg="'+i+'" title="As sessões desse período saem da Agenda">Apagar</button></li>').join("")+'</ul></div>':'')+
    '<p class="hint">É daqui (e de Agenda → Horários fixos) que vem o "semanal" ou "quinzenal": quem cadastra o horário escolhe. As sessões da Agenda e as mensalidades por sessão seguem este horário'+(h?'; quando ela muda de dia ou de hora, o horário de antes continua valendo até a véspera da primeira sessão no novo. Remarcação de uma sessão só não é aqui: desmarque no calendário e adicione a sessão extra':'')+'.</p>'+
    (h&&T.horSemHistorico()?'<p class="hint fx-hor-aviso">Para guardar o horário antigo falta atualizar o banco de dados (rode o supabase/schema.sql no Supabase). Até lá, mudar aqui muda também as sessões de antes.</p>':'')+'</form>';
}
function horLerForm(pre){
  const v=id=>(document.getElementById(pre+"-"+id)||{}).value||"",m=document.querySelector('input[name="'+pre+'-modo"]:checked');
  return {modo:m?m.value:"corrigir",frequencia:v("freq")==="quinzenal"?"quinzenal":"semanal",inicio:v("inicio"),hora:v("hora")||null};
}
// grava a mudança; devolve a mensagem para o aviso (ou {erro})
async function horSalvar(sb,atual,pid,f){
  const r=T.mudarHorario(atual&&atual.inicio?atual:null,{patient_id:pid,frequencia:f.frequencia,inicio:f.inicio,hora:f.hora},f.modo);
  if(r.erro)return {erro:r.erro};
  const {error,semHistorico}=await T.salvarHorario(sb,r.row);
  if(error)return {erro:"Não consegui salvar. Confira a internet e tente de novo."};
  const novo=T.horarioTxt(r.row);
  if(r.guardou&&!semHistorico)return {msg:"Horário novo a partir de "+fmtCurta(r.row.inicio)+": "+novo+". As sessões de antes continuam como eram ("+T.horarioTxt(atual)+")."};
  if(r.guardou)return {msg:"Horário salvo: "+novo+". O horário antigo não ficou guardado: falta atualizar o banco (rode o supabase/schema.sql)."};
  return {msg:(atual&&atual.inicio?"Horário corrigido: ":"Horário salvo: ")+novo+"."};
}
async function horApagarAnterior(sb,atual,i){
  const ants=T.normAnteriores(atual.anteriores);if(!ants[i])return {erro:"Esse horário já não está mais aqui."};
  ants.splice(i,1);
  const {error}=await T.salvarHorario(sb,{...atual,anteriores:ants});
  return error?{erro:"Não consegui salvar. Confira a internet e tente de novo."}:{msg:"Horário anterior apagado: as sessões daquele período saíram da Agenda."};
}
// trocar entre "a partir de" e "corrigir" muda o rótulo e a data sugerida
document.addEventListener("change",e=>{
  const pre=e.target.dataset&&e.target.dataset.horModo;if(!pre)return;
  const f=document.getElementById(pre+"-form"),inp=document.getElementById(pre+"-inicio"),lbl=document.getElementById(pre+"-inicio-lbl");if(!f||!inp)return;
  const atual=f.dataset.inicioAtual;
  if(e.target.value==="corrigir"){inp.value=atual;inp.removeAttribute("min");lbl.textContent="Primeira sessão (dá o dia da semana)";}
  else{inp.value="";if(atual)inp.min=T.shiftKey(atual,1);lbl.textContent="Primeira sessão no horário novo";}
});
function horariosHTML(){
  if(!A.pacientes.length)return '<p class="hint">Nenhuma paciente cadastrada ainda.</p>';
  return sugestoesHTML(sugestoesGoogle())+
    '<p class="hint">A data da primeira sessão dá o dia da semana e, no quinzenal, de qual semana ela é. Ao preencher, entra como <b>semanal</b> e salva sozinho: troque para quinzenal quando for o caso. Depois, <b>Mudar</b> (aqui ou na ficha dela): se a paciente passou para outro dia ou hora, as sessões de antes continuam como eram. Mudar aqui não altera o que já foi lançado no Financeiro.</p>'+
    '<ul class="ag-horarios">'+A.pacientes.map(p=>{
      const h=A.horarios[p.id]||{},semana=h.inicio?SEMANA[T.keyDate(h.inicio).getDay()]:"";
      if(h.inicio)return '<li'+(A.horEdit===p.id?' class="editando"':'')+'><span class="fin-v-nome" data-pv>'+esc(p.name)+'</span>'+
        '<span class="ag-hor-txt">'+esc(T.horarioTxt(h))+' <span class="muted">· desde '+fmtCurta(h.inicio)+(T.normAnteriores(h.anteriores).length?' · '+T.normAnteriores(h.anteriores).length+' anterior'+(T.normAnteriores(h.anteriores).length>1?'es':''):'')+'</span></span>'+
        (A.horEdit===p.id?horEditorHTML(h,{pre:"ag-hor",act:"data-ag",tirar:false})
          :'<button class="btn ghost cx-small" data-ag="hor-editar" data-arg="'+esc(p.id)+'">Mudar</button><button class="btn ghost cx-small" data-ag="sem-horario" data-arg="'+esc(p.id)+'">Tirar da agenda</button>')+'</li>';
      return '<li><span class="fin-v-nome" data-pv>'+esc(p.name)+'</span>'+
        '<label>Frequência<select data-ag-freq="'+esc(p.id)+'"><option value="semanal"'+(h.frequencia!=="quinzenal"?" selected":"")+'>Semanal</option><option value="quinzenal"'+(h.frequencia==="quinzenal"?" selected":"")+'>Quinzenal</option></select></label>'+
        '<label>Primeira sessão<input type="date" data-ag-inicio="'+esc(p.id)+'" value="'+esc(h.inicio||"")+'"></label>'+
        '<label>Hora<input type="time" data-ag-hora="'+esc(p.id)+'" value="'+esc(h.hora||"")+'"></label>'+
        '<span class="ag-semana muted">'+(semana?semana+"s":"Sem horário")+'</span>'+
        (h.inicio?'<button class="btn ghost cx-small" data-ag="sem-horario" data-arg="'+esc(p.id)+'">Tirar da agenda</button>':'')+'</li>';
    }).join("")+'</ul>';
}
function googleHTML(){
  if(A.semCfg)return '<p class="hint">Falta preparar o banco de dados: rode o arquivo supabase/schema.sql no SQL Editor do Supabase e abra esta tela de novo.</p>';
  const c=A.cfg,link=linkSessoes(),dur=[30,40,45,50,60,90].includes(Number(c.duracao))?Number(c.duracao):50;
  return '<h4 class="fin-tit">Suas sessões no Google Agenda</h4>'+
    '<p class="hint"><b>Já marca as sessões direto no Google?</b> Então não precisa deste link: ele criaria as mesmas sessões de novo lá. Use só a parte de baixo, que traz o Google para cá.</p>'+
    (link?'<p class="hint">Cole este link no Google Agenda para as sessões aparecerem lá, com o nome da paciente. Quem tiver o link vê os nomes e os horários: não envie para ninguém. Se ele vazar, gere um link novo.</p>'+
      '<div class="linkbox" id="ag-link">'+esc(link)+'</div>'+
      '<div class="btns"><button class="btn" data-ag="g-copiar">Copiar link</button>'+
        (A.confirmaLink?'<button class="btn warn cx-small" data-ag="g-novo-sim">Confirmar: o link antigo para de funcionar</button><button class="btn ghost cx-small" data-ag="g-novo-nao">Cancelar</button>'
          :'<button class="btn ghost cx-small" data-ag="g-novo">Gerar um link novo</button><button class="btn ghost cx-small" data-ag="g-desligar">Desligar</button>')+'</div>'+
      '<ol class="ag-passos"><li>No computador, abra o Google Agenda.</li><li>À esquerda, em <b>Outras agendas</b>, clique em <b>+</b> e escolha <b>Do URL</b>.</li><li>Cole o link e clique em <b>Adicionar agenda</b>.</li></ol>'+
      '<p class="hint">O Google atualiza essa agenda sozinho, mas pode levar algumas horas para mostrar uma mudança feita aqui.</p>'+
      '<label class="ag-dur">Duração de cada sessão no Google<select id="ag-dur">'+[30,40,45,50,60,90].map(n=>'<option value="'+n+'"'+(n===dur?" selected":"")+'>'+n+' minutos</option>').join("")+'</select></label>'
    :'<p class="hint">Gera um link secreto que o Google Agenda assina: as sessões daqui (horários fixos, desmarcadas e extras) aparecem lá numa agenda separada, com o nome da paciente.</p>'+
      '<div class="btns"><button class="btn" data-ag="g-criar">Criar o link para o Google</button></div>')+
    '<h4 class="fin-tit">Seus compromissos do Google aqui</h4>'+
    '<p class="hint">Cole o endereço secreto da sua agenda do Google: os compromissos dela aparecem em cinza no calendário daqui, junto das sessões. Só leitura: nada muda no Google.</p>'+
    '<form id="ag-form-google" class="ag-google-form"><input type="url" id="ag-google-url" autocomplete="off" spellcheck="false" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" value="'+esc(c.google_url||"")+'" aria-label="Endereço secreto no formato iCal">'+
      '<button class="btn" type="submit">Salvar</button>'+(c.google_url?'<button class="btn ghost" type="button" data-ag="g-tirar">Remover</button>':'')+'</form>'+
    (c.google_url?'<p class="hint">'+(A.gCarregando?'Lendo…':A.gErro?esc(A.gErro):A.gcal?'Lido. '+googleDoMes(A.ano,A.mes).length+' compromissos em '+nomeMes()+'.':'')+'</p>':'')+
    '<ol class="ag-passos"><li>No Google Agenda (no computador), clique na engrenagem e em <b>Configurações</b>.</li><li>À esquerda, em <b>Configurações das minhas agendas</b>, clique na sua agenda.</li>'+
      '<li>Em <b>Integrar agenda</b>, copie o <b>Endereço secreto no formato iCal</b> e cole aqui.</li></ol>'+
    '<p class="hint">Use o endereço da sua agenda, não o da agenda de sessões criada pelo link acima (senão as sessões aparecem duas vezes).</p>';
}
function conteudo(){
  if(A.semTabela)return '<section class="panel"><h3>Agenda</h3><p class="hint">Falta preparar o banco de dados: rode o arquivo supabase/schema.sql no SQL Editor do Supabase e abra esta tela de novo.</p></section>';
  if(A.erro)return '<section class="panel"><h3>Agenda</h3><p class="hint">Não consegui carregar. Confira a internet.</p></section>';
  if(!A.carregado)return '<section class="panel"><h3>Agenda</h3><p class="hint" data-carregando>Carregando…</p></section>';
  const nSem=A.aba==="mes"&&A.vista!=="mes"?(()=>{const ds=diasVisiveis();return sessoesDe(ds[0],ds[ds.length-1]).filter(s=>!s.desmarcada).length;})():null;
  const sobre=nSem==null?(A.secretaria?"Agenda da psicóloga":"Sessões, horários fixos e Google"):nSem+(nSem===1?" sessão":" sessões")+(A.vista==="dia"?" neste dia":" nesta semana");
  return '<header class="cab cab-linha ag-cab-tela"><div><p class="sobre">'+esc(sobre)+'</p><h1 class="titulo">Agenda</h1></div>'+navHTML()+'</header>'+
    '<section class="panel">'+
    '<div class="tabs" role="tablist">'+[["mes","Calendário"],["horarios","Horários fixos"],...(A.secretaria?[]:[["google","Google Agenda"],["equipe","Secretária"]])].map(([k,l])=>'<button class="tab" role="tab" data-ag="aba" data-arg="'+k+'" aria-selected="'+(A.aba===k)+'">'+l+'</button>').join("")+'</div>'+
    (A.aba==="horarios"?horariosHTML():A.aba==="google"&&!A.secretaria?googleHTML():A.aba==="equipe"&&!A.secretaria?equipeHTML():mesHTML())+'</section>';
}
function pintar(){const el=document.getElementById("ag-root");if(el)el.innerHTML=conteudo();}

/* ---------- ações ---------- */
document.addEventListener("click",async e=>{
  const b=e.target.closest("[data-ag]");if(!b||A.busy)return;
  const act=b.dataset.ag,arg=b.dataset.arg;
  if(act==="mes"){const d=new Date(A.ano,A.mes+Number(arg),1);A.ano=d.getFullYear();A.mes=d.getMonth();A.sel=null;A.selBloq=null;pintar();return;}
  if(act==="sem"||act==="dia"||act==="ir-dia"||act==="ir-hoje"){
    A.dia=act==="ir-hoje"?null:act==="ir-dia"?arg:T.shiftKey(diaAtual(),Number(arg)*(act==="sem"?7:1));
    const d=T.keyDate(diaAtual());if(act==="ir-hoje"){A.ano=hoje0.getFullYear();A.mes=hoje0.getMonth();}else{A.ano=d.getFullYear();A.mes=d.getMonth();}
    A.sel=null;A.selBloq=null;pintar();return;
  }
  if(act==="vista"){
    A.vista=arg;try{localStorage.setItem(VISTA_KEY,arg);}catch(_){}
    // o mês segue o dia à vista (e a semana, o mês aberto, se for o mês de hoje fica hoje)
    if(arg==="mes"){const d=T.keyDate(diaAtual());A.ano=d.getFullYear();A.mes=d.getMonth();}
    else if(!(A.ano===hoje0.getFullYear()&&A.mes===hoje0.getMonth())&&!(A.dia&&T.keyDate(A.dia).getMonth()===A.mes))A.dia=key(A.ano,A.mes,1);
    A.sel=null;A.selBloq=null;pintar();return;
  }
  if(act==="aba"){A.aba=arg;A.sel=null;pintar();return;}
  if(act==="fechar"){A.sel=null;A.selBloq=null;pintar();return;}
  if(act==="equipe-tirar"&&!A.secretaria){
    let error;try{({error}=await A.sb.from("equipe").delete().eq("owner",A.uid).eq("email",arg));}catch(x){error=x;}
    if(error){T.toast("Não consegui tirar o acesso. Confira a internet.");return;}
    T.toast("Acesso retirado.");A.equipe=null;pintar();return;
  }
  if(act==="bloq-sel"){const id=b.dataset.id,d=b.dataset.d;A.sel=null;A.selBloq=A.selBloq&&A.selBloq.id===id&&A.selBloq.data===d?null:{id,data:d};pintar();return;}
  if(act==="bloq-tirar"&&A.selBloq){const id=A.selBloq.id;A.selBloq=null;await gravar(A.sb.from("agenda_bloqueios").delete().eq("id",id),"Bloqueio retirado");return;}
  if(act==="g-ler"){A.gcal=null;lerGoogle();return;}
  if(act==="g-criar"||act==="g-novo-sim"){A.confirmaLink=false;await gravarCfg({feed_token:novoCodigo()},act==="g-criar"?"Link criado. Agora cole no Google Agenda.":"Link novo criado. Troque no Google Agenda: o antigo parou de funcionar.");return;}
  if(act==="g-novo"){A.confirmaLink=true;pintar();return;}
  if(act==="g-novo-nao"){A.confirmaLink=false;pintar();return;}
  if(act==="g-desligar"){await gravarCfg({feed_token:null},"Link desligado. A agenda de sessões no Google para de atualizar; você pode removê-la de lá.");return;}
  if(act==="g-tirar"){A.gcal=null;A.gErro=null;await gravarCfg({google_url:null},"Endereço removido.");return;}
  if(act==="g-copiar"){
    const t=linkSessoes();
    try{await navigator.clipboard.writeText(t);T.toast("Link copiado.");}
    catch(_){const el=document.getElementById("ag-link"),r=document.createRange();r.selectNodeContents(el);const sel=getSelection();sel.removeAllRanges();sel.addRange(r);T.toast("Selecionei o link. Copie com Ctrl+C.");}
    return;
  }
  if(act==="sel"){
    const dd=b.dataset.d,s=sessoesDoMes(A.horarios,A.excecoes,Number(dd.slice(0,4)),Number(dd.slice(5,7))-1).find(x=>x.patient_id===b.dataset.p&&x.data===dd&&x.tipo===b.dataset.t);
    A.sel=s||null;A.selBloq=null;if(s&&!A.secretaria)carregaNota(s.patient_id);pintar();return;
  }
  const s=A.sel;
  if(act==="desmarcar"&&s){A.sel=null;await gravar(A.sb.from("agenda_excecoes").insert({patient_id:s.patient_id,data:s.data,tipo:"desmarcada"}),"Sessão desmarcada");return;}
  if(act==="remarcar"&&s){
    const ex=A.excecoes.find(x=>x.tipo==="desmarcada"&&x.patient_id===s.patient_id&&x.data===s.data);A.sel=null;
    if(ex)await gravar(A.sb.from("agenda_excecoes").delete().eq("id",ex.id),"Sessão marcada de novo");
    return;
  }
  if(act==="apagar-extra"&&s){A.sel=null;await gravar(A.sb.from("agenda_excecoes").delete().eq("id",s.id),"Sessão extra retirada");return;}
  if(act==="hor-editar"){A.horEdit=arg;pintar();const el=document.getElementById("ag-hor-freq");if(el)el.focus();return;}
  if(act==="hor-cancelar"){A.horEdit=null;pintar();return;}
  if(act==="hor-ant-apagar"&&A.horEdit){
    if(A.busy)return;A.busy=true;const r=await horApagarAnterior(A.sb,A.horarios[A.horEdit],Number(arg));A.busy=false;
    T.toast(r.erro||r.msg);if(!r.erro)await carregar();return;
  }
  if(act==="sem-horario"){A.horEdit=null;await gravar(A.sb.from("agenda_horarios").delete().eq("patient_id",arg),"Horário retirado");return;}
  if(act==="sug-ok"){
    const lista=sugestoesGoogle().filter(x=>!A.sugFora.has(x.patient_id));if(!lista.length)return;
    const linhas=lista.map(x=>({patient_id:x.patient_id,frequencia:x.frequencia,inicio:x.inicio,hora:x.hora}));
    await gravar(A.sb.from("agenda_horarios").upsert(linhas,{onConflict:"patient_id"}),lista.length===1?"Horário cadastrado.":lista.length+" horários cadastrados.");
  }
});
// grava a configuração da agenda (uma linha por conta)
async function gravarCfg(campos,okMsg){
  if(A.busy)return false;
  A.busy=true;let error;
  try{({error}=await A.sb.from("agenda_config").upsert({...A.cfg,...campos},{onConflict:"owner"}));}catch(x){error=x;}
  A.busy=false;
  if(error){T.toast("Não consegui salvar. Confira a internet e tente de novo.");return false;}
  A.cfg={...A.cfg,...campos};pintar();
  if(okMsg)T.toast(okMsg);
  return true;
}
document.addEventListener("submit",async e=>{
  if(e.target.id==="ag-form-google"){
    e.preventDefault();if(A.busy)return;
    const u=document.getElementById("ag-google-url").value.trim();
    if(!/^https:\/\/calendar\.google\.com\/calendar\/ical\/[^\s/]+\/[^\s/]+\/basic\.ics$/.test(u)){T.toast("Esse não é o endereço secreto no formato iCal do Google. Ele começa com https://calendar.google.com/calendar/ical/ e termina com basic.ics.");return;}
    if(await gravarCfg({google_url:u},"Endereço salvo. Lendo a sua agenda do Google…")){A.gcal=null;lerGoogle();}
    return;
  }
  if(e.target.id==="ag-form-equipe"){
    e.preventDefault();if(A.busy||A.secretaria)return;
    const email=document.getElementById("ag-eq-email").value.trim().toLowerCase();
    if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){T.toast("Confira o e-mail.");return;}
    if((A.equipe||[]).some(x=>x.email===email)){T.toast("Esse e-mail já está cadastrado.");return;}
    let error;try{({error}=await A.sb.from("equipe").insert({email}));}catch(x){error=x;}
    if(error){T.toast("Não consegui cadastrar. Confira a internet e tente de novo.");return;}
    T.toast("Cadastrada. Agora peça ao suporte para criar o acesso dela.");A.equipe=null;pintar();return;
  }
  if(e.target.id==="ag-form-bloq"){
    e.preventDefault();if(A.busy)return;
    const v=id=>document.getElementById(id).value,ini=v("ag-bl-ini"),fim=v("ag-bl-fim");
    if(fim&&!ini){T.toast("Coloque também a hora em que o bloqueio começa.");return;}
    if(ini&&fim&&fim<=ini){T.toast("A hora final precisa ser depois da inicial.");return;}
    await gravar(A.sb.from("agenda_bloqueios").insert({...(A.dono?{owner:A.dono}:{}),data:v("ag-bl-data"),hora_ini:ini||null,hora_fim:fim||null,motivo:v("ag-bl-motivo").trim().slice(0,60),semanal:document.getElementById("ag-bl-semanal").checked}),"Horário bloqueado");
    return;
  }
  if(e.target.id==="ag-hor-form"){
    e.preventDefault();if(A.busy||!A.horEdit)return;
    const pid=A.horEdit;A.busy=true;const r=await horSalvar(A.sb,A.horarios[pid],pid,horLerForm("ag-hor"));A.busy=false;
    T.toast(r.erro||r.msg);if(r.erro)return;A.horEdit=null;await carregar();return;
  }
  if(e.target.id!=="ag-form-extra")return;
  e.preventDefault();if(A.busy)return;
  const v=id=>document.getElementById(id).value;
  await gravar(A.sb.from("agenda_excecoes").insert({patient_id:v("ag-ex-pac"),data:v("ag-ex-data"),tipo:"extra",hora:v("ag-ex-hora")||null}),"Sessão adicionada");
});
document.addEventListener("change",async e=>{
  if(e.target.dataset&&e.target.dataset.agSug){const id=e.target.dataset.agSug;if(e.target.checked)A.sugFora.delete(id);else A.sugFora.add(id);
    const ok=document.querySelector('[data-ag="sug-ok"]');if(ok)ok.disabled=sugestoesGoogle().every(x=>A.sugFora.has(x.patient_id));return;}
  if(e.target.id==="ag-dur"){await gravarCfg({duracao:Number(e.target.value)},"Duração salva.");return;}
  const ds=e.target.dataset||{},pid=ds.agFreq||ds.agInicio||ds.agHora;if(!pid)return;
  const li=e.target.closest("li"),inicio=li.querySelector("[data-ag-inicio]").value;
  if(!inicio){if(ds.agInicio&&A.horarios[pid])T.toast("Para tirar da agenda, use o botão ao lado.");return;} // sem a primeira sessão não dá para calcular as datas
  if(A.busy)return;A.busy=true;
  const r=await horSalvar(A.sb,A.horarios[pid],pid,{modo:"corrigir",frequencia:li.querySelector("[data-ag-freq]").value,inicio,hora:li.querySelector("[data-ag-hora]").value||null});
  A.busy=false;if(r.erro){T.toast(r.erro);return;}await carregar();
});

window.TrilhaAgenda={
  contar,sessoesDoMes,datasFixas,fixasDoMes,casaPaciente,sessoesEntre,usoPacotes,horEditorHTML,horLerForm,horSalvar,horApagarAnterior,
  html(){return '<div id="ag-root" style="display:flex;flex-direction:column;gap:18px">'+conteudo()+'</div>';},
  // o que já veio do Google fica guardado ao voltar para a tela (Atualizar busca de novo)
  mount(ctx){A.sb=ctx.sb;A.pacientes=ctx.pacientes;A.sel=null;A.selBloq=null;A.horEdit=null;A.notas={};A.confirmaLink=false;A.equipe=null;
    A.dono=ctx.dono||null;A.secretaria=!!ctx.secretaria;if(A.secretaria&&(A.aba==="google"||A.aba==="equipe"))A.aba="mes";carregar();}
};
})();
