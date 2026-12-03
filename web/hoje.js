/* Hoje: a tela inicial do painel. O plano do dia em vez de um painel cheio: a próxima sessão em destaque (com o que ficou
   combinado na última nota e o humor dela no app), a linha do dia (sessões e horários bloqueados) e, ao lado, só o que pede
   ação (escalas e exercícios que chegaram pelo app, anamnese enviada, o que falta receber), os aniversários e os próximos dias.
   Tudo vem do que já existe (Agenda, ficha, app e Financeiro); nada novo é guardado. */
(function(){
"use strict";
const T=window.Trilha,esc=T.esc;
const H={sb:null,pacientes:[],horarios:{},dados:null,prox:null,pedido:0,erro:false};
const CORES_AV=["#3A6884","#8F6650","#56704E","#6A5899","#9C5166","#4A5663","#7A5F00","#5C3A28"];
const IC={
  seta:'<path d="M9 6l6 6-6 6"/>',nota:'<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',escala:'<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  exercicio:'<path d="M4 12h3l2-6 4 12 2-6h5"/>',cifrao:'<path d="M12 3v18M16.5 7.5c-.7-1.3-2.4-2-4.5-2-2.6 0-4.3 1.3-4.3 3.1 0 4.4 9 2.4 9 6.8 0 1.9-1.9 3.2-4.7 3.2-2.3 0-4.1-.9-4.8-2.4"/>',
  anamnese:'<path d="M7 3h10v18H7z"/><path d="M10 8h4M10 12h4M10 16h2"/>',alerta:'<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>',
  bolo:'<path d="M4 20h16v-7H4z"/><path d="M4 16c2 1.5 4-1.5 6 0s4-1.5 6 0 2 0 4-1M12 13V9M12 6.5v.5"/>',check:'<path d="M5 12.5l4.5 4.5L19 7"/>',bloq:'<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'
};
const icon=(k,s)=>'<svg class="ic" viewBox="0 0 24 24" width="'+(s||18)+'" height="'+(s||18)+'" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+IC[k]+'</svg>';
const privado=()=>document.documentElement.classList.contains("privado");
function avatar(p,s){
  const ini=privado()?"•":String(p.name||"?").trim().split(/\s+/).filter(Boolean).map(w=>w[0]).slice(0,2).join("").toUpperCase()||"?";
  let h=0;for(const c of String(p.id))h=(h*31+c.charCodeAt(0))>>>0;
  return '<span class="avatar" aria-hidden="true" style="width:'+s+'px;height:'+s+'px;font-size:'+Math.round(s*.36)+'px;background:'+CORES_AV[h%CORES_AV.length]+'">'+esc(ini)+'</span>';
}
const pac=id=>H.pacientes.find(p=>p.id===id)||null;
const min=h=>{const m=/^(\d{1,2}):(\d{2})/.exec(h||"");return m?Number(m[1])*60+Number(m[2]):null;};
const hhmm=h=>String(h||"").slice(0,5);
const agoraMin=()=>{const d=new Date();return d.getHours()*60+d.getMinutes();};
const reais=v=>"R$ "+Number(v||0).toFixed(2).replace(".",",").replace(/\B(?=(\d{3})+(?!\d))/g,".");
async function q(p){try{const r=await p;return r&&!r.error?(r.data||[]):[];}catch(_){return [];}}

/* ---------- dados ---------- */
async function carregar(){
  const pedido=++H.pedido,sb=H.sb,hoje=T.todayKey(),fim=T.shiftKey(hoje,7),semana=T.shiftKey(hoje,-7);
  const desdeISO=new Date(Date.now()-7*864e5).toISOString();
  const [exc,bloq,cfg,esc_,exs,fin,anam]=await Promise.all([
    q(sb.from("agenda_excecoes").select("patient_id,data,tipo,hora").gte("data",hoje).lte("data",fim)),
    q(sb.from("agenda_bloqueios").select("data,hora_ini,hora_fim,motivo,semanal").lte("data",fim)),
    q(sb.from("agenda_config").select("duracao").limit(1)),
    q(sb.from("escala_respostas").select("patient_id,escala,dia,respostas,origem").gte("dia",semana)),
    q(sb.from("exercicio_registros").select("patient_id,exercicio,created_at").gte("created_at",desdeISO)),
    q(sb.from("fin_lancamentos").select("tipo,valor,acrescimo,data,pago_em,patient_id").is("pago_em",null).lte("data",hoje)),
    q(sb.from("anamnese_envios").select("patient_id,created_at,aplicado_em").is("aplicado_em",null))
  ]);
  if(pedido!==H.pedido)return;
  H.dados={hoje,exc,bloq,dur:Number(cfg[0]&&cfg[0].duracao)||50,esc:esc_,exs,fin,anam};
  H.erro=false;pintar();
  const s=proxima();
  if(s)carregarProxima(s.patient_id,pedido);
}
async function carregarProxima(id,pedido){
  const hoje=T.todayKey();
  const [cn,dias]=await Promise.all([
    q(H.sb.from("case_notes").select("data").eq("patient_id",id)),
    q(H.sb.from("days").select("day,humor").eq("patient_id",id).gte("day",T.shiftKey(hoje,-30)))
  ]);
  if(pedido!==H.pedido)return;
  const notas=((((cn[0]||{}).data||{}).notas||{}).itens||[]).filter(n=>n&&n.data<=hoje).sort((a,b)=>a.data<b.data?1:-1);
  const ult=notas.find(n=>String(n.proxima||"").trim());
  const hs=dias.map(d=>T.normHumor(d.humor)).filter(Boolean).map(h=>h.n);
  H.prox={id,proxima:ult?String(ult.proxima).trim():"",notaData:ult?ult.data:"",humor:hs.length?hs.reduce((a,b)=>a+b,0)/hs.length:null,nHumor:hs.length};
  pintar();
}

/* ---------- as contas ---------- */
// as sessões de um dia (horário fixo, sem as desmarcadas, mais as extras), em ordem de hora
function sessoesDoDia(k){
  const ag=window.TrilhaAgenda,d=H.dados;if(!ag||!d)return [];
  const out=[];
  H.pacientes.forEach(p=>{
    const exc=d.exc.filter(e=>e.patient_id===p.id);
    ag.sessoesEntre(H.horarios[p.id]||null,exc,k,k).forEach(s=>out.push({...s,patient_id:p.id,hora:s.hora||(H.horarios[p.id]||{}).hora||""}));
  });
  return out.sort((a,b)=>(min(a.hora)??9999)-(min(b.hora)??9999));
}
function bloqueiosDoDia(k){
  const dow=T.keyDate(k).getDay();
  return (H.dados?H.dados.bloq:[]).filter(b=>b.data===k||(b.semanal&&b.data<=k&&T.keyDate(b.data).getDay()===dow));
}
function proxima(){
  const k=T.todayKey(),agora=agoraMin(),dur=H.dados?H.dados.dur:50;
  return sessoesDoDia(k).find(s=>min(s.hora)!=null&&min(s.hora)+dur>agora)||null;
}
function pendencias(){
  const d=H.dados;if(!d)return [];
  const out=[],nomeE=id=>(T.ESCALAS[id]||{}).nome||id,ativas=new Set(H.pacientes.map(p=>p.id));
  d.esc.filter(r=>ativas.has(r.patient_id)&&T.alertaEscala(r.escala,r.respostas)).forEach(r=>out.push({id:r.patient_id,sec:"escalas",ic:"alerta",cls:"risco",txt:"Pergunta "+T.ESCALAS[r.escala].alerta.item+" do "+nomeE(r.escala)+" acima de zero"}));
  const porPac={};
  d.esc.filter(r=>ativas.has(r.patient_id)&&r.origem==="app"&&!T.alertaEscala(r.escala,r.respostas)).forEach(r=>{(porPac[r.patient_id]=porPac[r.patient_id]||new Set()).add(nomeE(r.escala));});
  Object.entries(porPac).forEach(([id,ns])=>out.push({id,sec:"escalas",ic:"escala",txt:"Respondeu "+[...ns].join(", ")+" no app"}));
  const ex={};d.exs.filter(r=>ativas.has(r.patient_id)).forEach(r=>{ex[r.patient_id]=(ex[r.patient_id]||0)+1;});
  Object.entries(ex).forEach(([id,n])=>out.push({id,sec:"exercicios",ic:"exercicio",txt:n===1?"Registrou um exercício":"Registrou "+n+" exercícios"}));
  [...new Set(d.anam.filter(a=>ativas.has(a.patient_id)).map(a=>a.patient_id))].forEach(id=>out.push({id,sec:"anamnese",ic:"anamnese",txt:"Enviou a anamnese pelo link"}));
  const rec=d.fin.filter(l=>l.tipo!=="despesa");
  if(rec.length)out.push({fin:true,ic:"cifrao",txt:(rec.length===1?"1 lançamento":rec.length+" lançamentos")+" a receber",sub:reais(rec.reduce((s,l)=>s+Number(l.valor||0)+Number(l.acrescimo||0),0))});
  return out;
}

/* ---------- tela ---------- */
function cabHTML(){
  const d=new Date(),h=d.getHours(),saud=h<12?"Bom dia":h<18?"Boa tarde":"Boa noite";
  const data=d.toLocaleDateString("pt-BR",{weekday:"long",day:"numeric",month:"long"});
  let lead="";
  if(H.dados){const dur=H.dados.dur,agora=agoraMin(),rest=sessoesDoDia(T.todayKey()).filter(s=>min(s.hora)==null||min(s.hora)+dur>agora).length;
    lead=rest?rest+(rest>1?" sessões":" sessão")+" pela frente hoje.":sessoesDoDia(T.todayKey()).length?"As sessões de hoje terminaram.":"Nenhuma sessão na agenda hoje.";}
  return '<header class="cab"><p class="sobre">'+esc(data.charAt(0).toUpperCase()+data.slice(1))+'</p><h1 class="titulo">'+saud+'.</h1>'+(lead?'<p class="lead">'+esc(lead)+'</p>':'')+'</header>';
}
function proxHTML(){
  const s=proxima(),agora=agoraMin(),dur=H.dados.dur;
  if(!s){
    const amanha=sessoesDoDia(T.shiftKey(T.todayKey(),1)).length;
    return '<section class="prox vazio" aria-label="Próxima sessão"><span class="prox-luz" aria-hidden="true"></span><h2>Dia livre a partir de agora.</h2><p class="muted">'+(amanha?"Amanhã: "+amanha+(amanha>1?" sessões.":" sessão."):"Nenhuma sessão amanhã.")+'</p></section>';
  }
  const p=pac(s.patient_id),ini=min(s.hora),emCurso=ini<=agora,falta=ini-agora,x=H.prox&&H.prox.id===s.patient_id?H.prox:null;
  const quando=emCurso?"Em sessão agora":falta<60?"Começa em "+falta+" min":"Próxima sessão";
  const hor=H.horarios[s.patient_id],sub=s.tipo==="extra"?"sessão extra":hor?"horário fixo, "+(hor.frequencia||"semanal"):"";
  const humor=x&&x.humor!=null?'<div class="prox-humor"><span class="rot">Humor no app · 30 dias</span><b>'+T.humorFace(Math.round(x.humor),22)+' média '+x.humor.toFixed(1).replace(".",",")+' · '+esc(T.humorLabel(Math.round(x.humor)).toLowerCase())+'</b><span class="muted">'+x.nHumor+(x.nHumor>1?" dias registrados":" dia registrado")+'</span></div>':'';
  return '<section class="prox" aria-label="Próxima sessão"><span class="prox-luz" aria-hidden="true"></span>'+
    '<div class="prox-topo"><span class="prox-quando">'+quando+'</span><span class="prox-hora num">'+esc(hhmm(s.hora))+'</span></div>'+
    '<div class="prox-quem">'+avatar(p,52)+'<div><h2 data-pv>'+esc(p.name)+'</h2>'+(sub?'<p>'+esc(sub)+'</p>':'')+'</div></div>'+
    (x?(x.proxima?'<blockquote class="prox-pauta"><span>Você deixou para esta sessão'+(x.notaData?' (nota de '+esc(T.keyDate(x.notaData).toLocaleDateString("pt-BR",{day:"2-digit",month:"2-digit"}))+')':'')+'</span><span data-pv>'+esc(x.proxima)+'</span></blockquote>':''):'<p class="muted prox-carregando">Buscando a última nota…</p>')+
    humor+
    '<div class="prox-acoes"><button class="btn" data-act="abrir" data-arg="'+esc(p.id)+'">Abrir a ficha</button>'+
    '<button class="btn ghost" data-act="abrir" data-arg="'+esc(p.id)+'" data-sec="notas">'+icon("nota")+' Notas de sessão</button></div></section>';
}
function linhaHTML(){
  const k=T.todayKey(),agora=agoraMin(),dur=H.dados.dur,prox=proxima();
  const itens=[...sessoesDoDia(k).map(s=>({t:"s",m:min(s.hora),s})),...bloqueiosDoDia(k).map(b=>({t:"b",m:min(b.hora_ini),b}))].sort((a,b)=>(a.m??-1)-(b.m??-1));
  if(!itens.length)return '<p class="muted" style="margin:0">Nada na agenda hoje.</p>';
  return '<ol class="linha-dia">'+itens.map(it=>{
    if(it.t==="b"){const b=it.b,hr=b.hora_ini?hhmm(b.hora_ini)+(b.hora_fim?"–"+hhmm(b.hora_fim):""):"dia todo";
      return '<li class="ld-item bloq"><span class="ld-hora num">'+esc(b.hora_ini?hhmm(b.hora_ini):"—")+'</span><span class="ld-ponto" aria-hidden="true"></span><div class="ld-corpo"><b>'+esc(b.motivo||"Horário bloqueado")+'</b><span>'+icon("bloq",13)+' '+esc(hr)+'</span></div><span></span></li>';}
    const s=it.s,p=pac(s.patient_id),feito=it.m!=null&&it.m+dur<=agora,atual=prox&&prox.patient_id===s.patient_id&&prox.hora===s.hora;
    return '<li class="ld-item'+(feito?" feito":"")+(atual?" atual":"")+'"><span class="ld-hora num">'+esc(hhmm(s.hora)||"—")+'</span><span class="ld-ponto" aria-hidden="true">'+(feito?icon("check",12):"")+'</span>'+
      '<button class="ld-corpo" data-act="abrir" data-arg="'+esc(p.id)+'"><b data-pv>'+esc(p.name)+'</b><span>'+(s.tipo==="extra"?"sessão extra":esc(((H.horarios[p.id]||{}).frequencia)||""))+'</span></button><span></span></li>';
  }).join("")+'</ol>';
}
function pendHTML(){
  const ps=pendencias();
  return '<section class="bloco" aria-label="Pede sua atenção"><div class="bloco-cab"><h3>Pede sua atenção</h3>'+(ps.length?'<span class="cont num">'+ps.length+'</span>':'')+'</div>'+
    (ps.length?'<ul class="lista-simples">'+ps.map(x=>{const p=x.id?pac(x.id):null;
      return '<li><button '+(x.fin?'data-act="fin"':'data-act="abrir" data-arg="'+esc(x.id)+'" data-sec="'+x.sec+'"')+'><span class="pend-ic '+(x.cls||x.ic)+'">'+icon(x.ic,17)+'</span>'+
        '<span class="ls-txt"><b>'+esc(x.txt)+'</b><span'+(p?' data-pv':'')+'>'+esc(p?p.name:x.sub||"Financeiro")+'</span></span>'+icon("seta",16)+'</button></li>';}).join("")+'</ul>'
      :'<p class="muted" style="margin:0">Nada esperando por você. Escalas e exercícios que chegarem pelo app, anamneses enviadas e o que falta receber aparecem aqui.</p>')+'</section>';
}
function anivHTML(){
  const an=window.TrilhaAniversarios,ps=an&&an.proximos?an.proximos(7):[];
  if(!ps.length)return "";
  return '<section class="bloco" aria-label="Aniversários"><div class="bloco-cab"><h3>Aniversários</h3><button class="link" data-act="aniv">Calendário '+icon("seta",15)+'</button></div><ul class="lista-simples">'+ps.map(x=>{
    const anos=x.d.getFullYear()-x.ano,quando=x.dias===0?"Hoje":x.dias===1?"Amanhã":"Em "+x.dias+" dias";
    return '<li><button data-act="aniv-abrir" data-arg="'+esc(x.id)+'"><span class="pend-ic bolo'+(x.dias===0?" hoje":"")+'">'+icon("bolo",17)+'</span><span class="ls-txt"><b data-pv>'+esc(x.nome)+'</b><span>'+quando+(anos>0&&anos<130?' · faz <span data-pv>'+anos+'</span> anos':'')+'</span></span>'+icon("seta",16)+'</button></li>';}).join("")+'</ul></section>';
}
function semanaHTML(){
  const k=T.todayKey();
  return '<section class="bloco" aria-label="Próximos dias"><div class="bloco-cab"><h3>Próximos dias</h3><button class="link" data-act="agenda">Agenda '+icon("seta",15)+'</button></div><div class="semana">'+
    Array.from({length:7},(_,i)=>{const d=T.shiftKey(k,i),dt=T.keyDate(d),n=sessoesDoDia(d).length;
      return '<button class="sem-dia'+(i===0?" hoje":"")+'" data-act="agenda" aria-label="'+esc(dt.toLocaleDateString("pt-BR",{weekday:"long",day:"numeric"}))+': '+n+(n===1?" sessão":" sessões")+'"><span>'+esc(dt.toLocaleDateString("pt-BR",{weekday:"short"}).replace(".",""))+'</span><b class="num">'+dt.getDate()+'</b><i class="sem-n">'+Array.from({length:Math.min(n,6)},()=>'<em></em>').join("")+'</i></button>';}).join("")+'</div></section>';
}
function conteudo(){
  if(!H.dados)return cabHTML()+'<p class="muted">Montando o seu dia…</p>';
  return cabHTML()+'<div class="hoje-grade"><div class="hoje-principal">'+proxHTML()+
    '<section class="bloco" aria-label="Linha do dia"><div class="bloco-cab"><h3>Linha do dia</h3><button class="link" data-act="agenda">Ver a agenda '+icon("seta",15)+'</button></div>'+linhaHTML()+'</section></div>'+
    '<aside class="hoje-lado">'+pendHTML()+anivHTML()+semanaHTML()+'</aside></div>';
}
function pintar(){const r=document.getElementById("hj-root");if(r)r.innerHTML=conteudo();}

window.TrilhaHoje={
  html(){return '<div id="hj-root" class="tela hoje">'+conteudo()+'</div>';},
  mount(ctx){
    H.sb=ctx.sb;H.pacientes=ctx.pacientes||[];H.horarios=ctx.horarios||{};H.prox=null;
    const an=window.TrilhaAniversarios;
    if(an&&an.proximos&&!an.carregado())an.carregar(ctx.sb,H.pacientes).then(ok=>{if(ok)pintar();}).catch(()=>{});
    carregar();
  }
};
})();
