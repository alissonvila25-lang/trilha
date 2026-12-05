/* Painel da psicóloga: login no Supabase, cadastro de pacientes, reforçadores, atividades e pontos. */
(function(){
"use strict";
const T=window.Trilha,CFG=window.TRILHA_CONFIG;
const sb=window.supabase.createClient(CFG.SUPABASE_URL,CFG.SUPABASE_ANON_KEY);

const S={
  patients:[],current:null,days:{},realidade:{},humor:{},tab:"caso",
  hasHumor:true, // false enquanto o schema.sql com a coluna days.humor não tiver sido rodado
  ativMes:null, // Ativação comportamental > Dia a dia: o mês aberto ("2026-11"); vazio = o mês atual
  draft:null,dirty:false,confirm:null,creating:false,busy:false,cmpKind:"week",lib:false,
  hasPhone:true, // false enquanto o schema.sql com a coluna telefone não tiver sido rodado
  tema:"cafe", // paleta escolhida em Cores (guardada na conta dela e na config de cada paciente)
  arq:new Set(), // pacientes arquivadas (ids, na conta dela: user_metadata.arquivados)
  verArq:false,railOpen:false,
  vista:"lista",lib:"hoje",resumos:{},busca:"",filtro:"todas",horarios:{}, // Pacientes: lista (tela inicial) ou ficha; busca, filtro e o horário fixo de cada uma
  ativTab:"resumo", // Ativação comportamental: "resumo" (a trilha dela) ou "config" (Configurar)
  cota:null,cotaAviso:0 // uso da IA no mês {gasto, limite} (null = banco sem a tabela ainda) e o último aviso dado (80/100)
};
const arquivada=p=>!!p&&S.arq.has(p.id);
const cur=()=>S.patients.find(p=>p.id===S.current)||null;
const SALVE_CFG="Salve ou descarte as alterações da Configuração antes de sair.";
const uid=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,6);

/* ---------- dados ---------- */
const COLS="id,name,token,config,point_offset,celebrated,created_at";
async function loadPatients(){
  let {data,error}=await sb.from("patients").select(COLS+(S.hasPhone?",telefone":"")).order("created_at");
  // banco ainda sem a coluna telefone: funciona igual, só sem o celular
  if(error&&S.hasPhone&&(error.code==="42703"||/telefone/.test(error.message||""))){
    S.hasPhone=false;({data,error}=await sb.from("patients").select(COLS).order("created_at"));
  }
  if(error)throw error;
  S.patients=data.map(p=>({...p,config:T.normConfig(p.config)}));
  ordenar();
  if(!cur()){const a=S.patients.find(x=>!arquivada(x))||S.patients[0];S.current=a?a.id:null;}
}
// a lista de pacientes em ordem alfabética, em todo o painel
function ordenar(){S.patients.sort((a,b)=>String(a.name).localeCompare(String(b.name),"pt-BR",{sensitivity:"base"}));}
async function loadDays(){
  S.days={};S.realidade={};S.humor={};
  if(!S.current)return;
  let {data,error}=await sb.from("days").select("day,done,realidade"+(S.hasHumor?",humor":"")).eq("patient_id",S.current);
  // banco ainda sem a coluna do Diário do humor: o resto funciona igual
  if(error&&S.hasHumor&&(error.code==="42703"||/humor/.test(error.message||""))){
    S.hasHumor=false;({data,error}=await sb.from("days").select("day,done,realidade").eq("patient_id",S.current));
  }
  if(error)throw error;
  data.forEach(d=>{S.days[d.day]=d.done||[];S.realidade[d.day]=d.realidade||{};const h=T.normHumor(d.humor);if(h)S.humor[d.day]=h;});
}
async function refresh(){
  if(S.secretaria){await loadSecretaria();render();return;}
  try{await loadPatients();await loadDays();}catch(e){T.toast("Não consegui carregar os dados. Confira a internet.");}
  await loadHorarios();
  render();
  loadResumos();
}
// horário fixo de cada paciente (da Agenda), para a lista e o cabeçalho da ficha; sem a tabela, fica sem
async function loadHorarios(){
  const antes=JSON.stringify(S.horarios);
  try{const {data,error}=await sb.from("agenda_horarios").select("patient_id,frequencia,inicio,hora");
    if(!error){S.horarios={};(data||[]).forEach(h=>{S.horarios[h.patient_id]=h;});}}catch(_){}
  return JSON.stringify(S.horarios)!==antes; // mudou?
}
/* Secretária: a conta dela está cadastrada (pelo e-mail) na equipe de uma psicóloga. Vê só a Agenda e o Financeiro dela;
   as pacientes (nome e celular) vêm de secretaria_contexto(). Quem não é secretária recebe null e segue normal. */
async function contextoSecretaria(){
  try{const {data,error}=await sb.rpc("secretaria_contexto");if(error||!data||!data.dono)return null;return data;}catch(_){return null;}
}
async function loadSecretaria(){
  const c=await contextoSecretaria();
  if(!c){T.toast("Não consegui carregar a agenda. Confira a internet.");return;}
  S.secretaria={dono:c.dono,fin:c.fin||{}};
  S.patients=(c.pacientes||[]).map(p=>({...p,config:T.normConfig({}),token:"",point_offset:0,celebrated:{}}));ordenar();
}
async function savePatient(fields,okMsg){
  const p=cur();if(!p)return false;
  if(fields.config)fields={...fields,config:{...fields.config,tema:S.tema}};
  const {error}=await sb.from("patients").update(fields).eq("id",p.id);
  if(error){T.toast("Não consegui salvar: "+error.message);return false;}
  Object.assign(p,fields);if(fields.config)p.config=T.normConfig(fields.config);
  if(fields.name)ordenar();
  if(okMsg)T.toast(okMsg);
  return true;
}

// usado pela Formulação ("levar submetas para a Trilha"): acrescenta as que ainda não existem, pelo nome
// usado pelas Cartas de intimidade: põe no app dela as fases liberadas (ou tira, com null)
async function setCartas(cartas){
  const p=cur();if(!p)return false;
  const {cartas:_,...resto}=p.config;
  return savePatient({config:cartas?{...resto,cartas}:resto});
}
// usado pelo recurso Escalas: o que fica pedido no app dela ([{id, desde}], ou vazio para tirar)
async function setEscalas(escalas){
  const p=cur();if(!p)return false;
  const {escalas:_,...resto}=p.config,lista=T.normEscalas(escalas);
  return savePatient({config:lista.length?{...resto,escalas:lista}:resto});
}
// usado pelo recurso Exercícios e materiais: o que fica liberado no app dela ([{id, desde}], ou vazio para tirar)
async function setExercicios(lista){
  const p=cur();if(!p)return false;
  const {exercicios:_,...resto}=p.config,l=T.normExercicios(lista);
  return savePatient({config:l.length?{...resto,exercicios:l}:resto});
}
// Exercícios e materiais: arquivos da Biblioteca liberados no app ([{id, titulo, tipo, desde}], ou vazio para tirar)
async function setMateriais(lista){
  const p=cur();if(!p)return false;
  const {materiais:_,...resto}=p.config,l=T.normMateriais(lista);
  return savePatient({config:l.length?{...resto,materiais:l}:resto});
}
// Modelo cognitivo: os exemplos que vão para o app dela (cópia do texto), ou nenhum
async function setModeloApp(itens){
  const p=cur();if(!p)return false;
  const {modelo:_,...resto}=p.config,m=T.normModeloApp({itens});
  return savePatient({config:m?{...resto,modelo:m}:resto});
}
async function addActivities(names){
  const p=cur();if(!p)return -1;
  const have=new Set(p.config.activities.map(a=>a.name.trim().toLowerCase()));
  const add=[];
  names.forEach(n=>{const name=n.trim().slice(0,200),k=name.toLowerCase();if(name&&!have.has(k)){have.add(k);add.push({id:uid("a"),name,suds:null});}});
  if(!add.length)return 0;
  // levou atividades para o app dela: Atividades e Reforçadores passam a aparecer lá
  if(!await savePatient({config:{...p.config,trilha:true,activities:[...p.config.activities,...add]}}))return -1;
  S.draft=null;S.dirty=false;
  return add.length;
}

/* ---------- telas ---------- */
// telas gerais, fora de uma paciente
const FERRAMENTAS=[["lib","Biblioteca"],["consulta","Consulta clínica"],["criar","Criar com IA"],["agenda","Agenda"],["fin","Financeiro"],["aniv","Aniversários"],["cores","Cores"]];
// o cabeçalho das ferramentas (frase curta e título grande); Hoje, Agenda e Financeiro têm o próprio
const CAB_FERR={lib:["Seus materiais, fora das pacientes","Biblioteca"],consulta:["Pergunte sobre técnicas, manuais e estudos. Sem dados de paciente.","Consulta clínica"],
  criar:["Materiais para as sessões e conteúdo para o Instagram","Criar com IA"],aniv:["Pela data de nascimento da anamnese","Aniversários"],cores:["O app das pacientes segue a mesma cor","Cores"]};
const telaDe=k=>k==="hoje"?window.TrilhaHoje:k==="lib"?window.TrilhaLibrary:k==="consulta"?window.TrilhaConsulta:k==="cores"?CORES:k==="aniv"?window.TrilhaAniversarios:k==="fin"?window.TrilhaFinanceiro:k==="agenda"?window.TrilhaAgenda:window.TrilhaCriar;
// Cores: escolhe a paleta do painel e do app das pacientes; cada cartão é uma miniatura com as cores dele
const CORES={
  html(){
    const f=fundoAtual();
    return '<section class="panel"><h3>Fundo</h3><div class="seg" role="group" aria-label="Fundo">'+[["claro","Claro"],["escuro","Escuro"],["auto","Igual ao aparelho"]].map(([k,l])=>
        '<button type="button" data-act="fundo-op" data-arg="'+k+'" aria-pressed="'+(f===k)+'">'+l+'</button>').join("")+'</div>'+
      '<p class="hint">Vale para o seu painel neste aparelho e combina com qualquer paleta: no escuro, o fundo leva um pouco do tom da cor escolhida. O app das pacientes continua claro, para as cores do SUDS e do humor ficarem legíveis.</p></section>'+
      '<section class="panel"><h3>Paleta</h3><p class="hint">A paleta vale para o seu painel e para o app das suas pacientes (elas veem a cor nova na próxima vez que abrirem). '+
      'As cores dos pontos, do SUDS e da Realidade não mudam, porque têm significado.</p>'+
      '<div class="tema-grid">'+Object.entries(T.TEMAS).map(([id,t])=>{
        const c=t.cores,on=S.tema===id;
        return '<button class="tema-card" data-act="tema" data-arg="'+id+'" aria-pressed="'+on+'"'+(S.busy?" disabled":"")+
          ' style="--t-bg:'+c.bg+';--t-surface:'+c.surface+';--t-ink:'+c.ink+';--t-muted:'+c.muted+';--t-line:'+c.line+';--t-accent:'+c.accent+';--t-soft:'+c["accent-soft"]+'">'+
          '<span class="tema-mini" aria-hidden="true"><span class="tema-bar"></span><span class="tema-txt"><b>Olá, Ana</b><i>12 pontos esta semana</i></span>'+
          '<span class="tema-row"><span class="tema-btn">Salvar</span><span class="tema-chip">SUDS 40</span></span></span>'+
          '<span class="tema-nome">'+T.esc(t.nome)+(on?' <span class="muted">· em uso</span>':'')+'</span></button>';
      }).join("")+'</div></section>';
  },
  mount(){}
};
/* Barra lateral: os botões que ficavam no topo viram ícones; os ⋯ abrem os nomes */
const ICON_PATH={
  recolher:'<path d="M11 7l-5 5 5 5M18 7l-5 5 5 5"/>',
  abrirMenu:'<path d="M13 7l5 5-5 5M6 7l5 5-5 5"/>',
  hoje:'<path d="M4 11l8-7 8 7"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/>',
  seta:'<path d="M9 6l6 6-6 6"/>',
  voltar:'<path d="M15 6l-6 6 6 6"/>',
  busca:'<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  sol:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  lua:'<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  grade:'<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>',
  mais:'<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  pacientes:'<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.6-3.3 3-5 6-5s5.4 1.7 6 5"/><path d="M16 5.2a3 3 0 0 1 0 5.6M18 14.3c1.6.7 2.6 2.3 3 4.7"/>',
  novo:'<circle cx="10" cy="8" r="3.2"/><path d="M4 19c.6-3.3 3-5 6-5 1.4 0 2.7.4 3.7 1.1"/><path d="M18 13v6M15 16h6"/>',
  editar:'<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  arquivo:'<rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v10h14V9M10 13h4"/>',
  lib:'<path d="M5 4h4v16H5zM10 4h4v16h-4z"/><path d="M15.5 4.8l3.8-1 3.7 15.5-3.8 1z" transform="translate(-1.5 .500)"/>',
  consulta:'<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  criar:'<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M18.5 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
  cores:'<path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-.8 2-1.8 0-1.3-1-1.7-1-3 0-1.1.9-2 2-2h2.5A3.5 3.5 0 0 0 21 10.7C21 6.4 17 3 12 3z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10.5" cy="7" r="1.2"/><circle cx="15.5" cy="7.5" r="1.2"/>',
  cifrao:'<circle cx="12" cy="12" r="9"/><path d="M15 9.2c-.5-1.2-1.6-1.9-3-1.9-1.800 0-3.100 1-3.100 2.300 0 3.200 6.300 1.600 6.300 4.800 0 1.300-1.400 2.300-3.200 2.300-1.500 0-2.700-.7-3.200-2M12 5.500v13"/>',
  agenda:'<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8.500 3v4M15.500 3v4"/>',
  bolo:'<path d="M4 20h16v-7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2z"/><path d="M4 15.5c1.3 1.3 2.7 1.3 4 0 1.3 1.3 2.7 1.3 4 0 1.3 1.3 2.7 1.3 4 0 1.3 1.3 2.7 1.3 4 0"/><path d="M12 11V7.5M12 4v.5"/>',
  atualizar:'<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/>',
  sair:'<path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10"/>',
  olho:'<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  olhoFechado:'<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.1 4M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'
};
const icon=k=>'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+ICON_PATH[k]+'</svg>';
const FER_ICON={lib:"lib",consulta:"consulta",criar:"criar",agenda:"agenda",fin:"cifrao",aniv:"bolo",cores:"cores"};
/* Menu: no computador, a barra lateral com os nomes; no celular, as abas de baixo (Pacientes, Agenda, Financeiro) e
   "Mais", que abre o menu inteiro por baixo. Olhinho e fundo claro/escuro ficam no pé do menu (e na barra de cima do celular). */
const MENU_KEY="organizer-menu-recolhido";
const menuRecolhido=()=>{try{return localStorage.getItem(MENU_KEY)==="1";}catch(_){return false;}};
// no computador, o menu pode ficar só com os ícones (os nomes aparecem ao passar o mouse); o aparelho lembra
const MARCA_HTML=()=>'<div class="marca-linha"><div class="marca" aria-hidden="true"><span class="marca-sinal"></span><span>Organizer<b>Clinica</b></span></div>'+
  '<button class="rail-recolher" data-painel="recolher" title="'+(menuRecolhido()?"Abrir o menu":"Recolher o menu")+'" aria-label="'+(menuRecolhido()?"Abrir o menu":"Recolher o menu")+'" aria-expanded="'+!menuRecolhido()+'">'+icon(menuRecolhido()?"abrirMenu":"recolher")+'</button></div>';
function peHTML(){
  const esc_=fundoEscuro(),pv=privado();
  return '<button class="pe-btn" data-painel="fundo" title="'+(esc_?"Usar fundo claro":"Usar fundo escuro")+'" aria-label="'+(esc_?"Usar fundo claro":"Usar fundo escuro")+'">'+icon(esc_?"sol":"lua")+'</button>'+
    (S.secretaria?'':'<button class="pe-btn" data-painel="privado" aria-pressed="'+pv+'" title="'+(pv?"Mostrar os dados das pacientes":"Esconder os dados das pacientes")+'" aria-label="'+(pv?"Mostrar os dados das pacientes":"Esconder os dados das pacientes")+'">'+icon(pv?"olhoFechado":"olho")+'</button>');
}
function renderAbas(p){
  const ab=document.getElementById("abas");if(!ab)return;
  const a=(act,ic,l,on)=>'<button class="aba-btn" data-act="'+act+'" aria-pressed="'+!!on+'">'+icon(ic)+'<span>'+l+'</span></button>';
  const noMenu=S.lib&&!["hoje","agenda","fin"].includes(S.lib);
  ab.innerHTML=(S.secretaria?'':a("hoje","hoje","Hoje",S.lib==="hoje"&&!S.railOpen)+a("home","pacientes","Pacientes",!S.lib&&!S.railOpen))+a("agenda","agenda","Agenda",S.lib==="agenda"&&!S.railOpen)+a("fin","cifrao","Financeiro",S.lib==="fin"&&!S.railOpen)+
    '<button class="aba-btn" data-act="rail" aria-expanded="'+S.railOpen+'" aria-pressed="'+(noMenu&&!S.railOpen)+'">'+icon("grade")+'<span>Mais</span></button>';
}
function renderRail(p,nArq){
  const nav=document.getElementById("rail");if(!nav)return;
  renderAbas(p);
  const it=(act,ic,label,on,extra)=>'<button class="rail-btn" data-act="'+act+'" title="'+label+'" aria-label="'+label+'"'+(on!=null?' aria-pressed="'+!!on+'"':'')+(extra||"")+'>'+icon(ic)+'<span class="rail-label">'+label+'</span></button>';
  if(S.secretaria){
    nav.innerHTML='<button class="rail-btn rail-toggle" data-act="rail" aria-expanded="'+S.railOpen+'" title="Fechar" aria-label="Fechar o menu">'+icon("mais")+'<span class="rail-label">Fechar</span></button>'+MARCA_HTML()+
      FERRAMENTAS.filter(([k])=>k==="agenda"||k==="fin").map(([k,l])=>it(k,FER_ICON[k],l,S.lib===k)).join("")+
      '<span class="rail-fim"></span><div class="rail-pe">'+peHTML()+it("refresh","atualizar","Atualizar")+it("logout","sair","Sair").replace('class="rail-btn"','class="rail-btn rail-sair"')+'</div>';
    nav.classList.toggle("aberta",S.railOpen);document.body.classList.toggle("rail-aberta",S.railOpen);return;
  }
  const ferr=k=>{const f=FERRAMENTAS.find(x=>x[0]===k),l=f[1];
      // aniversário hoje: um número no bolo (sem nome)
      const n=k==="aniv"?window.TrilhaAniversarios.hojeN():0,lab=n?l+" · hoje tem "+n+(n===1?" aniversário":" aniversários"):l;
      return it(k,FER_ICON[k],lab,S.lib===k).replace('<span class="rail-label">',n?'<i class="rail-badge" aria-hidden="true">'+n+'</i><span class="rail-label">':'<span class="rail-label">');
  };
  nav.innerHTML='<button class="rail-btn rail-toggle" data-act="rail" aria-expanded="'+S.railOpen+'" title="Fechar" aria-label="Fechar o menu">'+icon("mais")+'<span class="rail-label">Fechar</span></button>'+MARCA_HTML()+
    it("hoje","hoje","Hoje",S.lib==="hoje")+
    it("home","pacientes","Pacientes",!S.lib)+
    ferr("agenda")+ferr("fin")+'<span class="rail-sep" aria-hidden="true"></span>'+
    ["lib","consulta","criar","aniv","cores"].map(ferr).join("")+
    '<span class="rail-fim"></span>'+cotaHTML()+'<div class="rail-pe">'+peHTML()+it("refresh","atualizar","Atualizar")+it("logout","sair","Sair").replace('class="rail-btn"','class="rail-btn rail-sair"')+'</div>';
  nav.classList.toggle("aberta",S.railOpen);
  document.body.classList.toggle("rail-aberta",S.railOpen);
}
/* uso da IA no mês: o que a função gravou (ia_uso) contra o limite da conta (ia_limites). Na barra lateral, a
   porcentagem do limite; sem limite cadastrado, o gasto estimado em US$. Avisa uma vez aos 80% e quando acaba. */
const usd=v=>"US$ "+v.toFixed(2).replace(".",",");
function cotaHTML(){
  const c=S.cota;if(!c)return "";
  const pct=c.limite!=null?(c.limite>0?Math.min(100,Math.round(c.gasto*100/c.limite)):100):null;
  const txt=pct==null?"IA neste mês: "+usd(c.gasto):pct>=100?"Limite de IA do mês esgotado":"IA neste mês: "+pct+"% do limite";
  return '<div class="rail-ia'+(pct==null?"":pct>=100?" esgotou":pct>=80?" perto":"")+'" id="rail-ia" title="'+txt+'" role="status" aria-label="'+txt+'">'+
    (pct!=null?'<span class="rail-ia-barra" aria-hidden="true"><i style="width:'+pct+'%"></i></span>':'')+
    '<span class="rail-ia-num" aria-hidden="true">'+(pct!=null?pct+"%":usd(c.gasto).replace("US$ ","$"))+'</span><span class="rail-label" aria-hidden="true">'+txt+'</span></div>';
}
async function loadCota(){
  try{
    const {data,error}=await sb.rpc("ia_cota");
    const r=!error&&Array.isArray(data)&&data[0];
    S.cota=r?{gasto:Number(r.gasto)||0,limite:r.limite==null?null:Number(r.limite)}:null;
  }catch(_){S.cota=null;}
  const el=document.getElementById("rail-ia"),html=cotaHTML();
  if(el)el.outerHTML=html||'<span id="rail-ia" hidden></span>';
  else{const pe=document.querySelector("#rail .rail-pe");if(pe&&html)pe.insertAdjacentHTML("beforebegin",html);}
  const c=S.cota,pct=c&&c.limite!=null&&c.limite>0?c.gasto*100/c.limite:null;
  if(pct!=null&&pct>=100&&S.cotaAviso<100){S.cotaAviso=100;T.toast("O limite de IA deste mês acabou. Ele renova no dia 1º.");}
  else if(pct!=null&&pct>=80&&S.cotaAviso<80){S.cotaAviso=80;T.toast("Você já usou "+Math.round(pct)+"% do limite de IA deste mês.");}
}
// depois de cada pedido à IA (Formulação, Prontuário, Consulta, Criar), atualiza o medidor
let cotaTimer=0;
window.addEventListener("ia-usou",()=>{clearTimeout(cotaTimer);cotaTimer=setTimeout(loadCota,1500);});

/* olhinho: fechado, os nomes e os dados que identificam a paciente ficam escondidos (gravar a tela) */
const PV_KEY="painel-privado";
const privado=()=>document.documentElement.classList.contains("privado");
function setPrivado(on){
  document.documentElement.classList.toggle("privado",on);
  try{localStorage.setItem(PV_KEY,on?"1":"0");}catch(_){}
  const b=document.getElementById("pv-toggle");
  if(b){b.setAttribute("aria-pressed",String(on));b.innerHTML=icon(on?"olhoFechado":"olho");
    const l=on?"Mostrar os dados das pacientes":"Esconder os dados das pacientes (para gravar a tela)";b.title=l;b.setAttribute("aria-label",l);}
  document.querySelectorAll('[data-painel="privado"]').forEach(x=>{x.setAttribute("aria-pressed",String(on));x.innerHTML=icon(on?"olhoFechado":"olho");
    const l=on?"Mostrar os dados das pacientes":"Esconder os dados das pacientes";x.title=l;x.setAttribute("aria-label",l);});
}
try{if(localStorage.getItem(PV_KEY)==="1")document.documentElement.classList.add("privado");}catch(_){}
/* Fundo: claro (padrão), escuro ou igual ao aparelho; vale para este aparelho (o app das pacientes continua claro) */
const FUNDO_KEY="organizer-fundo";
const fundoAtual=()=>{const f=document.documentElement.dataset.fundo;return f==="escuro"||f==="auto"?f:"claro";};
const fundoEscuro=()=>fundoAtual()==="escuro"||(fundoAtual()==="auto"&&matchMedia("(prefers-color-scheme: dark)").matches);
function setFundo(f){
  f=f==="escuro"||f==="auto"?f:"claro";document.documentElement.dataset.fundo=f;
  try{localStorage.setItem(FUNDO_KEY,f);}catch(_){}
  marcarFundo();
}
// o ícone da aba é a marca do menu, na cor da paleta escolhida
function iconeDaAba(){
  const f=document.getElementById("fav");if(!f)return;
  const pr=document.createElement("span");pr.style.cssText="position:absolute;visibility:hidden;color:var(--accent);background:var(--accent-ink)";document.body.appendChild(pr);
  const cs=getComputedStyle(pr),a=cs.color,b=cs.backgroundColor;pr.remove();
  if(!a||!b||b==="rgba(0, 0, 0, 0)")return;
  f.href="data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 22 22"><rect width="22" height="22" rx="7" fill="'+a+'"/><rect x="11" y="6" width="5" height="10" rx="2" fill="'+b+'" fill-opacity=".9"/></svg>');
}
function marcarFundo(){
  iconeDaAba();
  const e=fundoEscuro(),l=e?"Usar fundo claro":"Usar fundo escuro";
  const b=document.getElementById("fundo-toggle");if(b){b.innerHTML=icon(e?"sol":"lua");b.title=l;b.setAttribute("aria-label",l);}
  document.querySelectorAll('[data-painel="fundo"]').forEach(x=>{x.innerHTML=icon(e?"sol":"lua");x.title=l;x.setAttribute("aria-label",l);});
  document.querySelectorAll('[data-act="fundo-op"]').forEach(x=>x.setAttribute("aria-pressed",String(x.dataset.arg===fundoAtual())));
}
try{matchMedia("(prefers-color-scheme: dark)").addEventListener("change",marcarFundo);}catch(_){}
// guarda a paleta na conta e leva para a config de todas as pacientes; devolve quantas não salvaram
async function salvarTema(id){
  const {error}=await sb.auth.updateUser({data:{tema:id}});
  let falhas=error?1:0;
  for(const p of S.patients){
    if(p.config.tema===id)continue;
    const config={...p.config,tema:id};
    const r=await sb.from("patients").update({config}).eq("id",p.id);
    if(r.error)falhas++;else p.config=T.normConfig(config);
  }
  return falhas;
}
// quem conta para os aniversários: arquivada fica de fora, mesmo com as arquivadas à vista na lista
const naoArquivadas=()=>S.patients.filter(x=>!arquivada(x));
// o aviso de aniversários aparece sem redesenhar a tela (ela pode estar digitando)
async function loadAniv(){
  try{await window.TrilhaAniversarios.carregar(sb,naoArquivadas());}catch(_){return;}
  renderRail(cur(),S.patients.filter(arquivada).length);window.TrilhaAniversarios.notificar();
  const el=document.getElementById("an-aviso"),html=window.TrilhaAniversarios.aviso();
  if(el)el.outerHTML=html;
  else if(html&&!S.lib){const t=document.querySelector("#main .topbar");if(t)t.insertAdjacentHTML("afterend",html);}
}
/* ---------- Pacientes: a lista é a tela inicial; cada linha abre a ficha (o endereço guarda qual) ---------- */
const DIAS_PL=["domingos","segundas","terças","quartas","quintas","sextas","sábados"];
const avatar=(p,s)=>T.avatar(p,s);
/* de relance na lista: a fase e quanto do plano já foi feito (da ficha) e o humor médio no app nos últimos 30 dias */
async function loadResumos(){
  const out={};
  try{const {data,error}=await sb.from("case_notes").select("patient_id,plano:data->plano");
    if(!error)(data||[]).forEach(r=>{const t=window.TrilhaCase.planoResumo(r.plano);if(t.total)out[r.patient_id]={pct:t.pct,fase:t.atual};});}catch(_){}
  if(S.hasHumor)try{const {data,error}=await sb.from("days").select("patient_id,day,humor").gte("day",T.shiftKey(T.todayKey(),-30));
    if(!error){const hs={};(data||[]).forEach(r=>{const h=T.normHumor(r.humor);if(h)(hs[r.patient_id]=hs[r.patient_id]||[]).push(h.n);});
      Object.entries(hs).forEach(([id,v])=>{(out[id]=out[id]||{}).humor=v.reduce((a,b)=>a+b,0)/v.length;out[id].nHumor=v.length;});}}catch(_){}
  const mudou=JSON.stringify(out)!==JSON.stringify(S.resumos)||!S.resumosOk;S.resumos=out;S.resumosOk=true;
  if(mudou&&S.vista==="lista"&&!S.lib&&!S.creating){const l=document.getElementById("pac-lista");if(l)l.innerHTML=linhasHTML();}
}
function horarioTxt(id){
  const h=S.horarios[id];if(!h||!h.inicio)return "";
  return DIAS_PL[T.keyDate(String(h.inicio).slice(0,10)).getDay()]+(h.hora?", "+String(h.hora).slice(0,5):"")+" · "+(h.frequencia||"semanal");
}
function desdeTxt(p){const d=new Date(p.created_at);return isNaN(d)?"":"desde "+d.toLocaleDateString("pt-BR",{month:"short",year:"numeric"}).replace(/\./g,"").replace(" de "," ");}
const FILTROS=[["todas","Todas"],["semanal","Semanais"],["quinzenal","Quinzenais"],["arq","Arquivadas"]];
function filtradas(){
  const f=S.filtro,q=T.normNome(S.busca);
  return S.patients.filter(x=>f==="arq"?arquivada(x):!arquivada(x)&&(f==="todas"||(S.horarios[x.id]&&S.horarios[x.id].frequencia===f)))
    .filter(x=>!q||T.normNome(x.name).includes(q));
}
function linhasHTML(){
  const l=filtradas(),espera=S.resumosOk?'':'<li hidden data-carregando></li>'; // fase, plano e humor ainda chegando: a entrada espera
  if(!l.length)return espera+'<li class="vazio-msg">'+(S.busca.trim()?"Ninguém com esse nome.":S.filtro==="arq"?"Nenhuma paciente arquivada.":"Ninguém aqui ainda.")+'</li>';
  return espera+l.map(x=>{const r=S.resumos[x.id]||{};
    return '<li><button class="pac-linha" data-act="abrir" data-arg="'+T.esc(x.id)+'">'+avatar(x,44)+
    '<span class="pac-nome"><b data-pv>'+T.esc(x.name)+'</b><span>'+T.esc(horarioTxt(x.id)||"Sem horário fixo na Agenda")+'</span></span>'+
    '<span class="pac-meta">'+(arquivada(x)?'<span class="tag">arquivada</span>':'')+(r.fase?'<span class="tag fase" title="Fase atual do plano de tratamento">'+T.esc(r.fase)+'</span>':'')+'</span>'+
    '<span class="pac-humor" title="'+(r.humor!=null?"Humor médio no app nos últimos 30 dias ("+r.nHumor+(r.nHumor>1?" registros":" registro")+")":"Sem registro de humor no app nos últimos 30 dias")+'">'+(r.humor!=null?T.humorFace(Math.round(r.humor),24):'')+'</span>'+
    '<span class="pac-anel" title="'+(r.pct!=null?r.pct+"% do plano de tratamento feito":"Sem plano de tratamento")+'">'+(r.pct!=null?T.anel(r.pct):'')+'</span>'+icon("seta")+'</button></li>';}).join("");
}
function listaHTML(){
  const ativas=S.patients.filter(x=>!arquivada(x)).length,nArq=S.patients.length-ativas;
  return '<header class="cab cab-linha"><div><p class="sobre">'+(ativas?ativas+" em acompanhamento":"Nenhuma paciente ainda")+'</p><h1 class="titulo">Pacientes</h1></div>'+
      '<button class="btn" data-act="new">'+icon("novo")+' Nova paciente</button></header>'+
    window.TrilhaAniversarios.aviso()+
    (S.patients.length?'<div class="filtros"><label class="busca">'+icon("busca")+'<input type="search" id="busca-pac" value="'+T.esc(S.busca)+'" placeholder="Buscar pelo nome" aria-label="Buscar paciente" autocomplete="off"></label>'+
      '<div class="seg" role="group" aria-label="Filtrar">'+FILTROS.filter(([k])=>k!=="arq"||nArq).map(([k,l])=>'<button type="button" data-act="filtro" data-arg="'+k+'" aria-pressed="'+(S.filtro===k)+'">'+l+(k==="arq"?" ("+nArq+")":"")+'</button>').join("")+'</div></div>'+
      '<ul class="pac-lista" id="pac-lista">'+linhasHTML()+'</ul>'
      :'<div class="panel"><p>Comece cadastrando a primeira paciente: ela ganha um link próprio para o app.</p><div class="btns"><button class="btn" data-act="new">Nova paciente</button></div></div>');
}
// horário fixo: o dia da semana vem da data da primeira sessão (como em Agenda > Horários fixos); a frequência é escolha dela
function horEditHTML(p){
  const h=S.horarios[p.id]||{};
  return '<form class="fx-hor" id="fx-hor-form"><label>Frequência<select id="fx-hor-freq"><option value="semanal"'+(h.frequencia!=="quinzenal"?" selected":"")+'>Semanal (toda semana)</option><option value="quinzenal"'+(h.frequencia==="quinzenal"?" selected":"")+'>Quinzenal (a cada 2 semanas)</option></select></label>'+
    '<label>Primeira sessão (dá o dia da semana)<input type="date" id="fx-hor-inicio" value="'+T.esc(String(h.inicio||"").slice(0,10))+'" required></label>'+
    '<label>Hora<input type="time" id="fx-hor-hora" value="'+T.esc(String(h.hora||"").slice(0,5))+'"></label>'+
    '<span class="btns"><button class="btn cx-small" type="submit">Salvar</button><button class="btn ghost cx-small" type="button" data-act="hor-cancelar">Cancelar</button>'+
    (h.inicio?'<button class="btn ghost cx-small" type="button" data-act="hor-tirar">Sem horário fixo</button>':'')+'</span>'+
    '<p class="hint">É daqui (e de Agenda → Horários fixos) que vem o "semanal" ou "quinzenal": quem cadastra o horário escolhe. As sessões da Agenda e as mensalidades por sessão seguem esta frequência.</p></form>';
}
function fichaCabHTML(p){
  const sub=[horarioTxt(p.id)||"sem horário fixo",desdeTxt(p)].filter(Boolean).join(" · ");
  return '<button class="voltar" data-act="home">'+icon("voltar")+'Pacientes</button>'+
    '<div class="fx-cab"><div class="fx-linha">'+avatar(p,52)+'<div class="fx-txt"><h1 class="fx-nome" data-pv>'+T.esc(p.name)+'</h1><p class="fx-sub">'+T.esc(sub)+
      (S.horEdit?'':' <button class="linkish fx-hor-mudar" data-act="hor-editar">'+(S.horarios[p.id]?"Mudar":"Definir horário")+'</button>')+'</p></div></div>'+
    (S.horEdit?horEditHTML(p):'')+
    '<div class="tabs fx-abas" role="tablist">'+[["caso","Ficha"],["acesso","Link, app e cadastro"]].map(([k,l])=>
      '<button class="tab" role="tab" data-tab="'+k+'" aria-selected="'+(S.tab===k)+'">'+l+'</button>').join("")+'</div></div>';
}
// o endereço acompanha a tela (voltar do navegador e recarregar a página funcionam)
function marcarEndereco(){
  if(S.secretaria)return;
  const h=S.lib?"#"+S.lib:S.vista==="ficha"&&S.current?"#paciente-"+S.current:"#pacientes";
  if(h&&location.hash!==h)history.pushState(null,"",h);
}
async function abrirPaciente(id,sec){
  if(S.dirty){T.toast(SALVE_CFG);return;}
  if(window.TrilhaCase.pending())window.TrilhaCase.flush();
  const mudou=S.current!==id;
  S.lib=false;S.creating=false;S.vista="ficha";S.current=id;
  if(mudou){S.draft=null;S.confirm=null;S.importing=null;S.horEdit=false;try{await loadDays();}catch(_){T.toast("Não consegui carregar o histórico.");}}
  if(mudou||sec){S.tab="caso";if(sec)window.TrilhaCase.setSection(sec);}
  render();marcarEndereco();window.scrollTo(0,0);
}
// a tela que o endereço pede: #paciente-<id>, #pacientes, #hoje ou uma ferramenta (#agenda, #fin...); sem nada, Hoje
async function irDoEndereco(){
  const h=location.hash.slice(1),m=/^paciente-(.+)$/.exec(h);
  if(m&&S.patients.some(x=>x.id===m[1])){await abrirPaciente(m[1]);return;}
  if(S.dirty)return;
  if(window.TrilhaCase.pending())window.TrilhaCase.flush();
  S.creating=false;
  if(h==="pacientes"){S.lib=false;S.vista="lista";}
  else S.lib=h==="hoje"||FERRAMENTAS.some(([k])=>k===h)?h:"hoje";
  render();
  if(!location.hash)history.replaceState(null,"","#"+(S.lib||"pacientes"));
}
window.addEventListener("popstate",()=>{if(!S.secretaria&&!document.getElementById("main").hidden)irDoEndereco();});
document.addEventListener("input",e=>{
  if(e.target.id!=="busca-pac")return;
  S.busca=e.target.value;const l=document.getElementById("pac-lista");if(l)l.innerHTML=linhasHTML();
});

/* Entrada animada (como no protótipo): só quando muda de tela, e uma vez só. As telas que buscam dados se desenham duas vezes
   ("Carregando…" e depois o conteúdo); por isso a entrada espera a tela ficar pronta (sem [data-carregando] e sem mudar por
   um instante, no máximo 1,5 s) e então anima o que está ali: o título sobe por trás de uma máscara, os blocos sobem em
   sequência e as barras do gráfico crescem. Redesenhar a mesma tela (digitando, por exemplo) não anima de novo. */
function animarTela(){
  const k=S.lib||((S.creating?"novo":S.vista)+":"+(S.vista==="ficha"?S.current+":"+S.tab:""));
  if(k===S.telaAnim)return;S.telaAnim=k;
  const m=document.getElementById("main");
  clearTimeout(S.animT);if(S.animObs){S.animObs.disconnect();S.animObs=null;}
  if(!m||!m.animate||matchMedia("(prefers-reduced-motion: reduce)").matches){if(m)m.classList.remove("prepara");return;}
  m.classList.add("prepara");const t0=performance.now();
  const pronto=()=>{
    if(m.querySelector("[data-carregando]")&&performance.now()-t0<1500){S.animT=setTimeout(pronto,60);return;}
    if(S.animObs){S.animObs.disconnect();S.animObs=null;}
    m.classList.remove("prepara");entrada(m);
  };
  S.animObs=new MutationObserver(()=>{clearTimeout(S.animT);S.animT=setTimeout(pronto,performance.now()-t0>1500?0:80);});
  S.animObs.observe(m,{childList:true,subtree:true});
  S.animT=setTimeout(pronto,80);
}
function entrada(m){
  const E="cubic-bezier(.2,.7,.2,1)",an=(el,kf,o)=>{try{el.animate(kf,Object.assign({duration:500,easing:E,fill:"backwards"},o));}catch(_){}};
  m.querySelectorAll(".titulo,.fx-nome").forEach(el=>an(el,[{clipPath:"inset(0 0 100% 0)",transform:"translateY(30%)"},{clipPath:"inset(0 0 -20% 0)",transform:"none"}],{duration:700}));
  // os blocos de cima (não os de dentro de outro bloco), na ordem da tela
  const sel=".cab .sobre,.cab .lead,.cab-linha>:not(div:first-child),.fx-sub,.voltar,.prox,.filtros,.fx-abas,.fin-cards,.cx-head,.cx-dupla,.ag-barra,.ag-sem-box,.ag-grade,.pac-lista>li,.hoje-principal>*,.hoje-lado>*,.tabs,.panel,.bloco,.fin-duas";
  const todos=[...m.querySelectorAll(sel)],set=new Set(todos);
  todos.filter(el=>{for(let p=el.parentElement;p&&p!==m;p=p.parentElement)if(set.has(p))return false;return true;})
    .slice(0,16).forEach((el,i)=>an(el,[{opacity:0,transform:el.classList.contains("prox")?"scale(.97)":"translateY(14px)"},{opacity:1,transform:"none"}],{delay:110+i*45}));
  [...m.querySelectorAll(".fin-b")].forEach((el,i)=>an(el,[{transform:"scaleY(0)"},{transform:"none"}],{duration:600,delay:250+(Number((el.parentElement.style.getPropertyValue("--i"))||0))*30}));
}
function render(){renderTela();animarTela();}
function renderTela(){
  const main=document.getElementById("main");
  if(S.secretaria&&S.lib!=="agenda"&&S.lib!=="fin")S.lib="agenda"; // a secretária só tem a Agenda e o Financeiro
  const p=cur();
  renderRail(p,S.patients.filter(arquivada).length);
  let html='';
  if(S.lib){
    const tela=telaDe(S.lib),cab=CAB_FERR[S.lib];
    main.innerHTML=html+(cab?'<header class="cab cab-linha"><div><p class="sobre">'+cab[0]+'</p><h1 class="titulo">'+cab[1]+'</h1></div></header>':'')+tela.html();
    document.getElementById("app").classList.add("xwide");
    tela.mount({sb,pacientes:naoArquivadas(),todas:S.patients,horarios:S.horarios,...(S.secretaria?{secretaria:true,dono:S.secretaria.dono,fin:S.secretaria.fin}:{})});
    return;
  }
  const app=document.getElementById("app");
  if(!S.creating&&(S.vista!=="ficha"||!p)){
    main.innerHTML=listaHTML();app.classList.add("xwide");return;
  }
  if(S.creating){
    html+='<button class="voltar" data-act="home">'+icon("voltar")+'Pacientes</button><form class="panel" id="new-form"><h3>Nova paciente</h3>'+
      '<label>Como o app vai chamar a paciente<input type="text" id="new-name" maxlength="80" placeholder="Primeiro nome ou apelido" required></label>'+
      '<p class="hint">Aparece no topo do app dela ("Olá, …"). Use só o primeiro nome ou um apelido.</p>'+
      (S.hasPhone?'<label>Celular (WhatsApp), opcional<input type="tel" id="new-phone" inputmode="tel" autocomplete="off" maxlength="25" placeholder="(11) 91234-5678"></label>'+
        '<p class="hint">Para o WhatsApp abrir direto a conversa com ela quando você enviar o link. Fica só no seu painel.</p>':'')+
      '<label style="flex-direction:row;align-items:center;gap:8px;font-weight:400"><input type="checkbox" id="new-template" checked style="width:auto">'+
      'Já começar com a hierarquia e os reforçadores da Escala SUDS</label>'+
      '<p class="hint">Preenche com a lista que vocês já cadastraram. Dá para editar ou apagar itens depois, em Ativação comportamental → Configurar — inclusive para outra paciente com uma lista diferente.</p>'+
      '<div class="btns"><button class="btn" type="submit">Criar</button><button class="btn ghost" type="button" data-act="cancel-new">Cancelar</button></div></form>';
  }
  else if(p){
    html+=fichaCabHTML(p)+
      (arquivada(p)?'<div class="panel cx-received cx-noprint"><b>Paciente arquivada.</b> Ela não aparece na lista de pacientes (só em Arquivadas); nada foi apagado. <button class="btn ghost cx-small" data-act="arquivar">Reativar</button></div>':'');
    html+=S.tab==="acesso"?accessHTML(p):window.TrilhaCase.html();
  }
  main.innerHTML=html;
  app.classList.toggle("xwide",!S.creating&&!!p);
  if(S.creating){const nn=document.getElementById("new-name");if(nn)nn.focus();return;}
  if(p&&S.tab==="acesso")drawQR(p);
  if(p&&S.tab==="caso")window.TrilhaCase.mount({sb,patient:p,addActivities,setCartas,setEscalas,setExercicios,setMateriais,setModeloApp,
    // o painel da trilha (pontos, histórico, evolução) aparece nos Recursos como "Ativação comportamental"
    // a Configuração (reforçadores, atividades, comemoração, pontos) fica dentro dela, em "Configurar"
    ativacao:{html:()=>ativacaoHTML(p),progress:()=>T.totalPoints(p.config,S.days,p.point_offset)+" pts",refresh,dirty:()=>S.dirty},
    // Diário do humor (Recursos): o que ela registra no app, e o que você registra aqui
    humor:{html:()=>humorHTML(p),progress:()=>{const n=Object.keys(S.humor).length;return n?n+(n>1?" dias":" dia"):(p.config.humor?"liberado":"");}}});
  const nn=document.getElementById("new-name");if(nn)nn.focus();
}

function fmtShort(k){return T.keyDate(k).toLocaleDateString("pt-BR",{day:"2-digit",month:"2-digit"});}
function cmpArrow(n,unit){
  if(n>0)return '<span class="cmp-up">▲ +'+n+' '+unit+'</span>';
  if(n<0)return '<span class="cmp-down">▼ '+n+' '+unit+'</span>';
  return '<span class="muted">sem mudança</span>';
}
const mesDe=k=>k.slice(0,7);
function mesLabel(m){const [y,mm]=m.split("-").map(Number);const t=new Date(y,mm-1,1).toLocaleDateString("pt-BR",{month:"long",year:"numeric"});return t.charAt(0).toUpperCase()+t.slice(1);}
function mesMais(m,n){const [y,mm]=m.split("-").map(Number),d=new Date(y,mm-1+n,1);return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0");}
const primeiroDia=dias=>Object.keys(dias).filter(k=>(dias[k]||[]).length).sort()[0]||null;
// a comparação mostra o período atual e até 5 anteriores (não antes do primeiro dia com atividade): dá para ver a tendência, não só o último
function compareHTML(p){
  const kind=S.cmpKind,ini=primeiroDia(S.days),rows=[];
  for(let o=0;o>-6;o--){const r=T.periodRange(kind,o);if(o<0&&(!ini||r.end<ini))break;rows.push({o,...T.periodStats(p.config,S.days,r)});}
  const max=Math.max(1,...rows.map(r=>r.points)),mes=kind==="month",aberto=S.ativMes||mesDe(T.todayKey());
  return '<div class="panel"><h3>Comparar progresso</h3>'+
    '<div class="tabs" role="tablist" style="max-width:240px">'+["week","month"].map(k=>
      '<button class="tab" role="tab" data-cmp="'+k+'" aria-selected="'+(kind===k)+'">'+(k==="week"?"Semanal":"Mensal")+'</button>').join("")+'</div>'+
    '<div class="cmp-hist">'+rows.map((r,i)=>{
      const ant=rows[i+1],nome=mes?mesLabel(mesDe(r.start)):fmtShort(r.start)+" a "+fmtShort(r.end);
      const tagA=mes?'button type="button" data-ativmes-ir="'+mesDe(r.start)+'" aria-pressed="'+(aberto===mesDe(r.start))+'"':'div';
      return '<'+tagA+' class="cmp-row'+(r.o===0?" atual":"")+'"><span class="cmp-nome">'+nome+(r.o===0?' <span class="muted">(em andamento)</span>':'')+'</span>'+
        '<span class="cmp-bar" aria-hidden="true"><i style="width:'+(r.points?Math.max(3,Math.round(r.points*100/max)):0)+'%"></i></span>'+
        '<span class="cmp-val"><b>'+r.points+' pts</b> · '+r.activeDays+(r.activeDays===1?' dia':' dias')+'</span>'+
        '<span class="cmp-delta">'+(ant?cmpArrow(r.points-ant.points,"pts"):'')+'</span></'+(mes?'button':'div')+'>';
    }).join("")+'</div>'+
    '<p class="hint" style="margin-top:4px">'+(rows.length<2?'Ainda não há '+(mes?'mês anterior':'semana anterior')+' com atividades para comparar.':'A seta compara com o período de baixo.')+
    (mes?' Toque num mês para ver o dia a dia dele.':' A semana atual pode estar incompleta ainda.')+'</p></div>';
}
// o mês dia a dia: quantas atividades em cada dia (calendário) e quais foram, com a avaliação de Realidade dela
function diaADiaHTML(p){
  const t=T.todayKey(),m=S.ativMes||mesDe(t),[y,mm]=m.split("-").map(Number),n=new Date(y,mm,0).getDate(),dow=(new Date(y,mm-1,1).getDay()+6)%7;
  const ini=primeiroDia(S.days),nomes=new Map(p.config.activities.map(a=>[a.id,a.name]));
  const dias=[];for(let d=1;d<=n;d++){const k=m+"-"+String(d).padStart(2,"0");dias.push({k,d,ids:S.days[k]||[]});}
  const max=Math.max(1,...dias.map(x=>x.ids.length)),feitos=dias.filter(x=>x.ids.length);
  const dataCurta=k=>{const s=T.keyDate(k).toLocaleDateString("pt-BR",{weekday:"short",day:"2-digit",month:"2-digit"}).replace(".","");return s.charAt(0).toUpperCase()+s.slice(1);};
  return '<div class="panel"><h3>Dia a dia</h3>'+
    '<div class="ad-nav"><button class="icon-btn" data-ativmes="-1" aria-label="Mês anterior"'+(ini&&mesDe(ini)<m?"":" disabled")+'>‹</button>'+
      '<b>'+mesLabel(m)+'</b><button class="icon-btn" data-ativmes="1" aria-label="Próximo mês"'+(m<mesDe(t)?"":" disabled")+'>›</button></div>'+
    '<div class="ad-cal" aria-hidden="true">'+["S","T","Q","Q","S","S","D"].map(x=>'<span class="ad-sem">'+x+'</span>').join("")+
      (dow?'<span style="grid-column:span '+dow+'"></span>':'')+
      dias.map(x=>{const q=x.ids.length;return '<span class="ad-dia nv'+(q?Math.min(4,Math.ceil(q*4/max)):0)+(x.k===t?" hoje":"")+(x.k>t?" fut":"")+'"><b>'+x.d+'</b>'+(q?'<small>'+q+'</small>':'')+'</span>';}).join("")+'</div>'+
    (feitos.length?'<p class="hint">'+feitos.length+(feitos.length>1?' dias':' dia')+' com atividade neste mês, '+feitos.reduce((a,x)=>a+x.ids.length,0)+' no total.</p>'+
      '<ul class="ad-lista">'+feitos.reverse().map(x=>{const rv=S.realidade[x.k]||{};
        return '<li><span class="ad-data">'+T.esc(dataCurta(x.k))+'</span><span class="ad-ativs">'+x.ids.map(id=>
          '<span class="ad-ativ">'+T.esc(nomes.get(id)||"Atividade que saiu da lista")+(rv[id]!=null?' <span class="evo-dot '+T.sudsClass(rv[id])+'" title="'+T.esc(T.realidadeShort(rv[id]))+'">'+rv[id]+'</span>':'')+'</span>').join("")+'</span></li>';
      }).join("")+'</ul>':'<p class="hint">Nenhuma atividade marcada neste mês.</p>')+'</div>';
}

/* ---------- Diário do humor (Recursos da Formulação) ----------
   Ela registra no app (se liberado); você também pode registrar aqui. Gráfico do mês, meses comparados, emoções e o dia a dia. */
const HM={mes:null,form:null}; // form: {dia,n,e:[],t,novo} enquanto registra ou corrige um dia
function humorHTML(p){
  if(HM.pid!==p.id){HM.pid=p.id;HM.form=null;HM.mes=null;}
  const t=T.todayKey(),m=HM.mes||mesDe(t),[y,mm]=m.split("-").map(Number),n=new Date(y,mm,0).getDate();
  const ks=Object.keys(S.humor).sort(),ini=ks[0]||null,lib=!!p.config.humor;
  let h='<div class="panel"><h3>No app dela</h3>'+
    '<label class="hm-lib"><input type="checkbox" id="app-humor" style="width:auto"'+(lib?" checked":"")+(S.hasHumor?"":" disabled")+'> Diário do humor</label>'+
    '<p class="hint">'+(lib?'Ela vê a aba Humor no app e registra como se sentiu em cada dia (até 7 dias para trás): uma carinha, as emoções e, se quiser, o que aconteceu.'
      :'Liberado, ela registra no app como se sentiu em cada dia. Você também pode registrar aqui, numa sessão.')+'</p>'+
    (S.hasHumor?'':'<p class="hint" style="color:var(--high)">Falta atualizar o banco: rode o arquivo schema.sql no Supabase para o Diário do humor funcionar.</p>')+'</div>';
  if(HM.form)h+=humorFormHTML();
  const dias=[];for(let d=1;d<=n;d++){const k=m+"-"+String(d).padStart(2,"0");dias.push({d,k,x:S.humor[k]||null});}
  const reg=dias.filter(z=>z.x),media=reg.length?reg.reduce((a,z)=>a+z.x.n,0)/reg.length:null;
  h+='<div class="panel"><div class="hm-topo"><h3>Humor do mês</h3>'+
    (S.hasHumor&&!HM.form?'<button class="btn ghost cx-small" data-hm="novo">+ Registrar humor</button>':'')+'</div>'+
    '<div class="ad-nav"><button class="icon-btn" data-hm-mes="-1" aria-label="Mês anterior"'+(ini&&mesDe(ini)<m?"":" disabled")+'>‹</button>'+
      '<b>'+mesLabel(m)+'</b><button class="icon-btn" data-hm-mes="1" aria-label="Próximo mês"'+(m<mesDe(t)?"":" disabled")+'>›</button></div>'+
    (reg.length?humorGrafico(dias)+'<p class="hint">'+reg.length+(reg.length>1?' dias registrados':' dia registrado')+' · média '+media.toFixed(1).replace(".",",")+' ('+T.humorLabel(Math.round(media)).toLowerCase()+')</p>'
      :'<p class="hint">Nenhum registro de humor neste mês.</p>')+'</div>';
  // meses comparados: média e quantos dias registrados, do atual até 5 anteriores
  if(ini){
    const rows=[];for(let i=0;i<6;i++){const mk=mesMais(mesDe(t),-i);if(mk<mesDe(ini))break;const xs=ks.filter(k=>mesDe(k)===mk).map(k=>S.humor[k].n);rows.push({mk,q:xs.length,md:xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null});}
    if(rows.length>1)h+='<div class="panel"><h3>Comparar meses</h3><div class="cmp-hist">'+rows.map((r,i)=>{const ant=rows[i+1],dif=r.md!=null&&ant&&ant.md!=null?Math.round((r.md-ant.md)*10)/10:null;
      return '<button type="button" class="cmp-row" data-hm-ir="'+r.mk+'" aria-pressed="'+(r.mk===m)+'"><span class="cmp-nome">'+mesLabel(r.mk)+(i===0?' <span class="muted">(em andamento)</span>':'')+'</span>'+
        '<span class="cmp-bar" aria-hidden="true"><i class="'+(r.md!=null?T.humorClass(Math.round(r.md)):'')+'" style="width:'+(r.md!=null?Math.round(r.md*20):0)+'%"></i></span>'+
        '<span class="cmp-val">'+(r.md!=null?'<b>média '+r.md.toFixed(1).replace(".",",")+'</b> · '+r.q+(r.q>1?' dias':' dia'):'<span class="muted">sem registro</span>')+'</span>'+
        '<span class="cmp-delta">'+(dif==null?'':dif>0?'<span class="cmp-up">▲ +'+String(dif).replace(".",",")+'</span>':dif<0?'<span class="cmp-down">▼ '+String(dif).replace(".",",")+'</span>':'<span class="muted">igual</span>')+'</span></button>';
    }).join("")+'</div><p class="hint">Média de 1 (muito mal) a 5 (muito bem). Toque num mês para abrir.</p></div>';
  }
  if(reg.length){
    const cont={};reg.forEach(z=>z.x.e.forEach(e=>{cont[e]=(cont[e]||0)+1;}));
    const em=Object.entries(cont).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
    if(em.length)h+='<div class="panel"><h3>Emoções do mês</h3><div class="hm-emocoes">'+em.map(([e,q])=>'<span class="hm-chip">'+T.esc(e)+' <b>'+q+'</b></span>').join("")+'</div></div>';
    h+='<div class="panel"><h3>Dia a dia</h3><ul class="hm-lista">'+reg.slice().reverse().map(z=>
      '<li>'+T.humorFace(z.x.n,30)+'<div class="hm-item"><div class="hm-item-topo"><b>'+T.esc(T.dayLabel(z.k))+'</b><span class="muted">'+T.esc(T.humorLabel(z.x.n))+'</span>'+
        '<button class="linkish" data-hm-edit="'+z.k+'"'+(S.hasHumor?"":" disabled")+'>Corrigir</button></div>'+
        (z.x.e.length?'<div class="hm-emocoes">'+z.x.e.map(e=>'<span class="hm-chip">'+T.esc(e)+'</span>').join("")+'</div>':'')+
        (z.x.t?'<p class="hm-texto" data-pv>'+T.esc(z.x.t)+'</p>':'')+
        (z.x.p?'<p class="hint hm-privado">Escreveu algo só para ela neste dia (fica no celular dela).</p>':'')+'</div></li>').join("")+'</ul></div>';
  }
  return h;
}
// gráfico do mês: um ponto por dia registrado (1 embaixo, 5 em cima), ligado só entre dias seguidos
function humorGrafico(dias){
  const W=36+dias.length*20,H=150,x=d=>36+(d-.5)*20,yv=v=>12+(5-v)*28;
  let g='<svg class="hm-graf" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Humor em cada dia do mês, de 1 (muito mal) a 5 (muito bem)">';
  for(let v=1;v<=5;v++)g+='<line x1="34" x2="'+(W-4)+'" y1="'+yv(v)+'" y2="'+yv(v)+'" class="hm-grade"/>'+T.humorFace(v,18,' x="8" y="'+(yv(v)-9)+'"');
  dias.forEach(z=>{if(z.d===1||z.d%5===0)g+='<text x="'+x(z.d)+'" y="'+(H-2)+'" class="hm-eixo">'+z.d+'</text>';});
  for(let i=1;i<dias.length;i++){const a=dias[i-1],b=dias[i];if(a.x&&b.x)g+='<line x1="'+x(a.d)+'" y1="'+yv(a.x.n)+'" x2="'+x(b.d)+'" y2="'+yv(b.x.n)+'" class="hm-linha"/>';}
  dias.forEach(z=>{if(z.x)g+='<circle cx="'+x(z.d)+'" cy="'+yv(z.x.n)+'" r="5.5" class="hm-ponto '+T.humorClass(z.x.n)+'"><title>'+T.esc(T.dayLabel(z.k)+": "+T.humorLabel(z.x.n))+'</title></circle>';});
  return '<div class="hm-graf-box">'+g+'</svg></div>';
}
function humorFormHTML(){
  const f=HM.form,t=T.todayKey();
  return '<div class="panel hm-form"><h3>'+(f.novo?"Registrar humor":"Corrigir o registro")+'</h3>'+
    '<label class="cx-inline">Dia <input type="date" id="hm-dia" value="'+T.esc(f.dia)+'" max="'+t+'" style="width:auto"'+(f.novo?"":" disabled")+'></label>'+
    '<div class="hm-faces" role="radiogroup" aria-label="Como ela se sentiu">'+T.HUMOR.map(([v,l])=>
      '<button type="button" class="hm-opc" role="radio" data-hm-n="'+v+'" aria-checked="'+(f.n===v)+'">'+T.humorFace(v,36)+'<span>'+l+'</span></button>').join("")+'</div>'+
    '<span class="eyebrow">Emoções (opcional)</span><div class="hm-emocoes">'+T.EMOCOES.map(e=>
      '<button type="button" class="hm-chip opc" data-hm-e="'+T.esc(e)+'" aria-pressed="'+f.e.includes(e)+'">'+T.esc(e)+'</button>').join("")+'</div>'+
    '<label>O que aconteceu (opcional)<textarea id="hm-t" rows="3" maxlength="600">'+T.esc(f.t)+'</textarea></label>'+
    '<div class="btns"><button class="btn" data-hm="salvar"'+(f.n?"":" disabled")+'>Salvar</button><button class="btn ghost" data-hm="cancelar">Cancelar</button>'+
      (f.novo?'':'<button class="btn ghost" data-hm="apagar">Apagar o registro</button>')+'</div></div>';
}
async function humorGravar(dia,h){
  // corrigir a carinha não apaga a marca de que ela escreveu algo só para ela (o texto continua no celular dela)
  if(h&&!h.t&&S.humor[dia]&&S.humor[dia].p)h={...h,p:true};
  const {error}=await sb.from("days").upsert({patient_id:S.current,day:dia,humor:h},{onConflict:"patient_id,day"});
  if(error)throw error;
  if(h)S.humor[dia]=T.normHumor(h);else delete S.humor[dia];
  if(!S.days[dia])S.days[dia]=[];
}
function sudsTrailHTML(h){
  if(h.sudsHistory.length)return h.sudsHistory.map(x=>'<b>'+x.value+'</b>'+(x.date?' ('+fmtShort(x.date)+')':' (início)')).join(' → ');
  return h.suds!=null?'previsto '+h.suds:'';
}
// Ativação comportamental (Recursos da Formulação): a trilha dela e, em Configurar, o que antes era a aba Configuração
function ativacaoHTML(p){
  return '<div class="tabs cx-noprint" role="tablist" style="max-width:360px">'+[["resumo","Acompanhar"],["config","Configurar"]].map(([k,l])=>
      '<button class="tab" role="tab" data-ativ="'+k+'" aria-selected="'+(S.ativTab===k)+'">'+l+'</button>').join("")+'</div>'+
    (S.ativTab==="config"?configHTML(p):summaryHTML(p));
}
function summaryHTML(p){
  if(S.ativPid!==p.id){S.ativPid=p.id;S.ativMes=null;} // outra paciente: volta para o mês atual
  const total=T.totalPoints(p.config,S.days,p.point_offset);
  const todayKey=T.todayKey();
  const today=new Set(S.days[todayKey]||[]);
  const realToday=S.realidade[todayKey]||{};
  const doneToday=p.config.activities.filter(a=>today.has(a.id));
  const hist=T.realidadeHistory(p.config,S.realidade);
  return '<section class="score">'+T.scoreHTML(p.config,S.days,p.point_offset)+'</section>'+
    T.nudgeHTML(p.config,total).replace("Falta pouco para você conseguir","Falta pouco para ela conseguir").replace("Só mais um pouco! ","")+
    '<div class="panel"><h3>Hoje</h3>'+(doneToday.length?'<ul class="done-list">'+doneToday.map(a=>{
      const rv=realToday[a.id];
      return '<li>'+T.esc(a.name)+' — '+(rv!=null?'<span class="evo-dot '+T.sudsClass(rv)+'" style="margin-left:4px">'+rv+'</span> <span class="muted">'+T.esc(T.realidadeShort(rv))+'</span>':'<span class="muted">ainda sem avaliação da paciente</span>')+'</li>';
    }).join("")+'</ul>':'<p class="hint">Nada marcado hoje ainda.</p>')+'</div>'+
    compareHTML(p)+diaADiaHTML(p)+
    '<div style="display:flex;flex-direction:column;gap:6px"><span class="eyebrow">Pontos por dia · últimos 14 dias</span>'+T.weekHTML(p.config,S.days,14)+'</div>'+
    (hist.length?'<div class="panel"><h3>Evolução por atividade</h3>'+
      '<p class="hint">Como ela avaliou cada vez que fez, na ordem em que aconteceu. Se os números forem caindo, é sinal de que a ansiedade real está diminuindo com a exposição.</p>'+
      '<div>'+hist.map(h=>'<div class="evo-row"><div class="evo-head"><span class="evo-name">'+T.esc(h.name)+'</span>'+
        (sudsTrailHTML(h)?'<span class="muted" style="font-size:12px">Meta SUDS: '+sudsTrailHTML(h)+'</span>':'')+'</div>'+
        '<div class="evo-track">'+h.points.map(pt=>'<span class="evo-dot '+T.sudsClass(pt.value)+'" title="'+T.esc(T.dayLabel(pt.day))+': '+T.esc(T.realidadeShort(pt.value))+'">'+pt.value+'</span>').join('<span class="evo-arrow">→</span>')+'</div>'+
        (h.points.length>1?'<p class="muted" style="font-size:12px;margin:4px 0 0">'+
          (h.delta>0?'Começou relatando '+h.first+', a mais recente foi '+h.last+' — caiu '+h.delta+' pontos de desconforto.':
           h.delta<0?'Começou relatando '+h.first+', a mais recente foi '+h.last+' — subiu '+Math.abs(h.delta)+' pontos de desconforto.':
           'Sem mudança até agora: sempre relatou '+h.last+'.')+'</p>':'')+
        '</div>').join("")+
      '</div></div>':"")+
    '<div style="display:flex;flex-direction:column;gap:8px"><span class="eyebrow">Reforçadores</span>'+T.rewardsHTML(p.config,total)+'</div>';
}

function configHTML(p){
  if(!S.draft){S.draft=JSON.parse(JSON.stringify(p.config));sortDraft();S.dirty=false;}
  const d=S.draft,total=T.totalPoints(p.config,S.days,p.point_offset);
  const cf=S.confirm;
  return '<div class="panel"><h3>Reforçadores</h3><p class="hint">Nome e quantos pontos ela precisa acumular. O aviso de "falta pouco" sai faltando 5 pontos (até 99) ou 10 pontos (100 ou mais).</p>'+
    '<div class="list">'+d.rewards.map((r,i)=>'<div class="row"><input type="text" id="rn-'+T.esc(r.id)+'" data-rw="'+i+'" data-f="name" value="'+T.esc(r.name)+'" aria-label="Nome do reforçador">'+
      '<input type="number" id="rp-'+T.esc(r.id)+'" min="1" data-rw="'+i+'" data-f="points" value="'+T.esc(r.points)+'" aria-label="Pontos"><button class="icon-btn" id="rx-'+T.esc(r.id)+'" data-del-rw="'+i+'" aria-label="Remover reforçador">×</button></div>').join("")+'</div>'+
    '<div class="btns"><button class="btn ghost" data-add="rw">+ Reforçador</button><button class="btn ghost" data-import-open="rw">Colar lista</button></div>'+
    (S.importing==="rw"?importHTML("rw","Um por linha: nome e pontos separados por ponto e vírgula ou tabulação (dá para copiar duas colunas do Excel).\nEx.: Comer uma sobremesa; 25"):"")+'</div>'+

    '<div class="panel"><h3>Atividades da hierarquia</h3><p class="hint">Cada atividade feita no dia vale 1 ponto. O número é o SUDS previsto (0 a 100), opcional.</p>'+
    '<div class="list">'+d.activities.map((a,i)=>'<div class="row"><input type="text" id="an-'+T.esc(a.id)+'" data-ac="'+i+'" data-f="name" value="'+T.esc(a.name)+'" aria-label="Atividade">'+
      '<input type="number" id="as-'+T.esc(a.id)+'" min="0" max="100" step="5" data-ac="'+i+'" data-f="suds" value="'+(a.suds==null?"":T.esc(a.suds))+'" placeholder="SUDS" aria-label="SUDS"><button class="icon-btn" id="ax-'+T.esc(a.id)+'" data-del-ac="'+i+'" aria-label="Remover atividade">×</button></div>').join("")+'</div>'+
    '<div class="btns"><button class="btn ghost" data-add="ac">+ Atividade</button><button class="btn ghost" data-import-open="ac">Colar lista</button></div>'+
    (S.importing==="ac"?importHTML("ac","Uma por linha: nome e SUDS separados por ponto e vírgula ou tabulação (dá para copiar as colunas da planilha).\nEx.: Ir para o trabalho; 75"):"")+'</div>'+

    '<div class="panel"><h3>Comemoração</h3><p class="hint">O que aparece na tela quando ela alcança um reforçador.</p>'+
    '<select id="celeb">'+Object.entries(T.CELEB_LABEL).map(([k,l])=>'<option value="'+k+'"'+(d.celebration===k?" selected":"")+'>'+l+'</option>').join("")+'</select>'+
    '<div class="btns"><button class="btn ghost" data-test="confete">Testar confete</button><button class="btn ghost" data-test="baloes">Testar balões</button><button class="btn ghost" data-test="fogos">Testar fogos</button></div></div>'+

    '<div class="panel"><h3>Pontos</h3><p class="hint">Ajuste manual (bônus ou correção). Total atual: <b>'+total+'</b> pts.</p>'+
    '<div class="btns"><input type="number" id="adj" value="5" style="width:90px" aria-label="Quantidade de pontos"><button class="btn ghost" data-adj="1">Somar</button><button class="btn ghost" data-adj="-1">Subtrair</button></div>'+
    '<p class="hint">Recomeçar zera os pontos e libera todos os reforçadores de novo. O histórico de dias continua salvo.</p>'+
    '<div class="btns">'+(cf==="reset"?'<button class="btn warn" data-confirm="reset">Confirmar: zerar pontos</button><button class="btn ghost" data-confirm="no">Cancelar</button>':'<button class="btn ghost" data-ask="reset">Recomeçar ciclo</button>')+'</div></div>'+

    (S.dirty?'<div class="savebar"><span class="muted" style="margin-right:auto;font-size:14px">Alterações não salvas</span><button class="btn ghost" data-draft="discard">Descartar</button><button class="btn" data-draft="save">Salvar</button></div>':"");
}
function sortDraft(){S.draft.rewards.sort(T.byPoints);S.draft.activities.sort(T.bySuds);}
function importHTML(kind,help){
  return '<div style="display:flex;flex-direction:column;gap:8px"><textarea id="import-text" placeholder="'+T.esc(help)+'"></textarea>'+
    '<div class="btns"><button class="btn" data-import="'+kind+'">Adicionar à lista</button><button class="btn ghost" data-import-open="">Fechar</button></div></div>';
}

function patientLink(p){return new URL("./?p="+p.token,location.href).href;}
function anamneseLink(p){return new URL("./anamnese.html?p="+p.token,location.href).href;}
/* Celular: guarda só os dígitos com o código do país. Aceita "(11) 91234-5678", "11912345678",
   "+55 11 91234-5678" ou um número de fora com "+". "" = apagar; null = número que não dá para usar. */
function normPhone(v){
  const t=String(v||"").trim();if(!t)return "";
  let d=t.replace(/\D/g,"");
  if(t.startsWith("+")||d.startsWith("00")){d=d.replace(/^00/,"");return d.length>=8&&d.length<=15?d:null;}
  d=d.replace(/^0+/,""); // 011 9... → 11 9...
  if(d.length===10||d.length===11)return "55"+d;
  if((d.length===12||d.length===13)&&d.startsWith("55"))return d;
  return null;
}
function fmtPhone(d){
  if(!d)return "";
  if(d.startsWith("55")&&(d.length===12||d.length===13)){const n=d.slice(4);return "("+d.slice(2,4)+") "+n.slice(0,n.length-4)+"-"+n.slice(-4);}
  return "+"+d;
}
const PHONE_ERR="Confira o celular: DDD e número, por exemplo (11) 91234-5678. De outro país, comece com + e o código do país.";
// com o celular salvo, o WhatsApp abre direto a conversa dela; sem, abre a lista de conversas para escolher
function waLink(text,phone){return "https://wa.me/"+(phone||"")+"?text="+encodeURIComponent(text);}
function waApp(p){return waLink("Oi, "+p.name+"! Este é o link do seu app"+(T.temTrilha(p.config,S.days)?" de atividades":"")+": "+patientLink(p)+"\nAbra no celular e toque em \"Adicionar à tela inicial\".",p.telefone);}
function waAnamnese(p){return waLink("Oi, "+p.name+"! Antes da nossa próxima sessão, preencha a sua ficha de anamnese por este link: "+anamneseLink(p)+"\nPode responder com calma; as respostas vêm só para mim.",p.telefone);}
function waLabel(p){return p.telefone?"Enviar no WhatsApp dela":"Enviar pelo WhatsApp";}
function phoneHTML(p){
  if(!S.hasPhone)return '<p class="hint">Para guardar o celular dela e o WhatsApp abrir direto na conversa, rode o <b>schema.sql</b> atualizado no Supabase (SQL Editor) e recarregue esta página.</p>';
  return '<label for="phone" style="margin-top:6px">Celular (WhatsApp)</label>'+
    '<div class="btns"><input type="tel" id="phone" data-pv inputmode="tel" autocomplete="off" maxlength="25" value="'+T.esc(fmtPhone(p.telefone))+'" placeholder="(11) 91234-5678" style="flex:1" aria-label="Celular (WhatsApp)">'+
    '<button class="btn ghost" data-act="phone">Salvar celular</button></div>'+
    '<p class="hint">Opcional. Com o celular salvo, os botões do WhatsApp abrem direto a conversa com ela, com a mensagem pronta: é só tocar em enviar. O número fica só no seu painel; o app dela não recebe.</p>';
}
function accessHTML(p){
  const cf=S.confirm;
  return '<div class="panel"><h3>Editar ou excluir</h3>'+
    '<div class="btns"><input type="text" id="rename" data-pv value="'+T.esc(p.name)+'" maxlength="80" style="flex:1" aria-label="Nome"><button class="btn ghost" data-act="rename">Salvar nome</button></div>'+
    phoneHTML(p)+
    '<p class="hint">'+(arquivada(p)?'Paciente arquivada: não aparece na lista de pacientes. Reativar traz de volta.':'Terminou o acompanhamento? Arquivar tira a paciente da lista sem apagar nada; dá para reativar quando quiser.')+'</p>'+
    '<div class="btns"><button class="btn ghost" data-act="arquivar">'+(arquivada(p)?"Reativar paciente":"Arquivar paciente")+'</button></div>'+
    '<p class="hint">Excluir apaga a paciente e todo o histórico dela. Não dá para desfazer.</p>'+
    '<div class="btns">'+(cf==="delete"?'<button class="btn warn" data-confirm="delete">Confirmar: excluir '+T.esc(T.pv(p.name))+'</button><button class="btn ghost" data-confirm="no">Cancelar</button>':'<button class="btn ghost" data-ask="delete">Excluir paciente</button>')+'</div></div>'+
    '<div class="panel"><h3>Link da paciente</h3>'+
    '<p class="hint">Envie este link para ela (WhatsApp, por exemplo) ou mostre o QR code na consulta. Ela não precisa criar conta. Depois de abrir, é só instalar na tela inicial.</p>'+
    '<div class="linkbox" id="plink">'+T.esc(patientLink(p))+'</div>'+
    '<div class="btns"><button class="btn" data-act="copy" data-arg="app">Copiar link</button><a class="btn ghost" data-wa="app" href="'+T.esc(waApp(p))+'" target="_blank" rel="noopener">'+waLabel(p)+'</a><span class="muted" style="font-size:14px">Código: <b style="letter-spacing:.08em">'+T.esc(p.token)+'</b></span></div>'+
    '<div class="qr" id="qr"></div>'+
    '<h4 style="margin:8px 0 0">O que aparece no app dela</h4>'+
    '<label style="flex-direction:row;align-items:center;gap:8px;font-weight:400"><input type="checkbox" id="app-trilha" style="width:auto"'+(T.temTrilha(p.config,S.days)?" checked":"")+'>Atividades e Reforçadores</label>'+
    '<label style="flex-direction:row;align-items:center;gap:8px;font-weight:400"><input type="checkbox" id="app-humor" style="width:auto"'+(p.config.humor?" checked":"")+(S.hasHumor?"":" disabled")+'>Diário do humor</label>'+
    '<label style="flex-direction:row;align-items:center;gap:8px;font-weight:400"><input type="checkbox" id="app-mascote" style="width:auto"'+(p.config.mascote?" checked":"")+'>Mascote: um bichinho que cresce conforme ela usa o app</label>'+
    '<p class="hint">Cartas de intimidade: '+(p.config.cartas?'liberadas. Para tirar, vá em Formulação → Cartas de intimidade.':'não liberadas. Para liberar, vá em Formulação → Cartas de intimidade.')+'</p>'+
    '<p class="hint">Quem tiver esse link consegue abrir o app dela. Se ele vazar, gere um código novo: o link antigo para de funcionar e você envia o novo.</p>'+
    '<div class="btns">'+(cf==="token"?'<button class="btn warn" data-confirm="token">Confirmar: trocar código</button><button class="btn ghost" data-confirm="no">Cancelar</button>':'<button class="btn ghost" data-ask="token">Gerar novo código</button>')+'</div></div>'+
    '<div class="panel"><h3>Anamnese para ela preencher</h3>'+
    '<p class="hint">Ela responde pelo celular, sem conta, e as respostas entram sozinhas na Anamnese da aba Formulação. Se você já tiver escrito algo num campo, a resposta dela aparece ali para você escolher.</p>'+
    '<div class="linkbox" id="alink">'+T.esc(anamneseLink(p))+'</div>'+
    '<div class="btns"><button class="btn" data-act="copy" data-arg="an">Copiar link</button><a class="btn ghost" data-wa="an" href="'+T.esc(waAnamnese(p))+'" target="_blank" rel="noopener">'+waLabel(p)+'</a></div>'+
    '<p class="hint">Usa o mesmo código do app: se você gerar um código novo, este link também muda.</p></div>';
}
function drawQR(p){
  const box=document.getElementById("qr");if(!box||!window.qrcode)return;
  const qr=window.qrcode(0,"M");qr.addData(patientLink(p));qr.make();
  box.innerHTML=qr.createSvgTag({cellSize:4,margin:2,scalable:true});
}

/* ---------- ações ---------- */
function parseLines(text){
  return text.split(/\r?\n/).map(l=>l.trim()).filter(Boolean).map(l=>{
    const parts=l.split(/\t|;/).map(s=>s.trim());
    const num=parts.length>1?parts[parts.length-1].match(/\d+/):null;
    const name=(num?parts.slice(0,-1).join(" "):parts.join(" ")).replace(/\s+/g," ").trim();
    return {name,num:num?Number(num[0]):null};
  }).filter(x=>x.name);
}
function markDirty(){if(!S.dirty){S.dirty=true;render();}}

document.addEventListener("click",async e=>{
  const b=e.target.closest("button");if(!b||S.busy)return;
  const p=cur(),ds=b.dataset;
  if(b.id==="pv-toggle"||ds.painel==="privado"){setPrivado(!privado());render();return;}
  if(b.id==="fundo-toggle"||ds.painel==="fundo"){setFundo(fundoEscuro()?"claro":"escuro");return;}
  if(ds.painel==="recolher"){const on=!menuRecolhido();try{localStorage.setItem(MENU_KEY,on?"1":"0");}catch(_){}document.body.classList.toggle("menu-recolhido",on);renderRail(p,S.patients.filter(arquivada).length);return;}
  if(ds.act==="fundo-op"){setFundo(ds.arg);return;}
  if(S.railOpen&&b.closest("#abas")&&ds.act!=="rail"){S.railOpen=false;}
  if(ds.act==="rail"){S.railOpen=!S.railOpen;renderRail(p,S.patients.filter(arquivada).length);return;}
  if(S.railOpen&&b.closest("#rail")){S.railOpen=false;renderRail(p,S.patients.filter(arquivada).length);}
  if(ds.act==="home"||((ds.act==="new"||ds.act==="edit-patient")&&S.lib)){
    if(S.dirty){T.toast(SALVE_CFG);return;}
    S.lib=false;if(ds.act==="home"){
      if(window.TrilhaCase.pending())window.TrilhaCase.flush();
      S.creating=false;S.vista="lista";render();marcarEndereco();window.scrollTo(0,0);
      loadHorarios().then(mudou=>{if(mudou&&S.vista==="lista"&&!S.lib&&!S.creating){const l=document.getElementById("pac-lista");if(l)l.innerHTML=linhasHTML();}});return;}
  }
  if(ds.act==="abrir"){abrirPaciente(ds.arg,ds.sec);return;}
  if(ds.act==="hor-editar"){S.horEdit=true;render();const el=document.getElementById("fx-hor-freq");if(el)el.focus();return;}
  if(ds.act==="hor-cancelar"){S.horEdit=false;render();return;}
  if(ds.act==="hor-tirar"&&p){
    S.busy=true;let error;try{({error}=await sb.from("agenda_horarios").delete().eq("patient_id",p.id));}catch(x){error=x;}S.busy=false;
    if(error){T.toast("Não consegui salvar. Confira a internet e tente de novo.");return;}
    S.horEdit=false;await loadHorarios();render();T.toast("Sem horário fixo. As sessões dela saem da Agenda (as extras continuam).");return;
  }
  if(ds.act==="nota"){window.TrilhaCase.novaNota();await abrirPaciente(ds.arg,"notas");return;}
  if(ds.act==="hoje"){
    if(S.dirty){T.toast(SALVE_CFG);return;}
    if(!S.lib&&window.TrilhaCase.pending())window.TrilhaCase.flush();
    S.lib="hoje";S.creating=false;render();marcarEndereco();window.scrollTo(0,0);return;
  }
  if(ds.act==="filtro"){S.filtro=ds.arg;render();return;}
  if(ds.act==="ver-arq"){S.verArq=!S.verArq;render();T.toast(S.verArq?"As arquivadas aparecem no fim da lista de pacientes.":"Arquivadas escondidas da lista.");return;}
  if(ds.act==="arquivar"&&p){
    const on=!arquivada(p),set=new Set(S.arq);if(on)set.add(p.id);else set.delete(p.id);
    S.busy=true;let error;try{({error}=await sb.auth.updateUser({data:{arquivados:[...set]}}));}catch(e){error=e;}S.busy=false;
    if(error){T.toast("Não consegui salvar. Confira a internet e tente de novo.");return;}
    S.arq=set;loadAniv();
    render();
    T.toast(on?T.pv(p.name)+" arquivada. Ela sai da lista de pacientes; para ver de novo, use o filtro Arquivadas em Pacientes.":T.pv(p.name)+" voltou para a lista de pacientes.");
    return;
  }
  if(ds.cmp){S.cmpKind=ds.cmp;render();return;}
  if(ds.ativmes){S.ativMes=mesMais(S.ativMes||mesDe(T.todayKey()),Number(ds.ativmes));render();return;}
  if(ds.ativmesIr){S.ativMes=ds.ativmesIr;render();const el=document.querySelector(".ad-nav");if(el)el.scrollIntoView({block:"nearest",behavior:"smooth"});return;}
  if(ds.hmMes){HM.mes=mesMais(HM.mes||mesDe(T.todayKey()),Number(ds.hmMes));render();return;}
  if(ds.hmIr){HM.mes=ds.hmIr;render();return;}
  if(ds.hmN){if(HM.form){HM.form.n=Number(ds.hmN);render();}return;}
  if(ds.hmE){if(HM.form){const e=ds.hmE,l=HM.form.e;HM.form.e=l.includes(e)?l.filter(x=>x!==e):[...l,e];render();}return;}
  if(ds.hmEdit){const x=S.humor[ds.hmEdit];if(!x)return;HM.form={dia:ds.hmEdit,n:x.n,e:[...x.e],t:x.t,novo:false};render();window.scrollTo({top:0,behavior:"smooth"});return;}
  if(ds.hm){
    const t=T.todayKey();
    if(ds.hm==="novo"){HM.form={dia:t,n:S.humor[t]?S.humor[t].n:null,e:S.humor[t]?[...S.humor[t].e]:[],t:S.humor[t]?S.humor[t].t:"",novo:true};render();return;}
    if(ds.hm==="cancelar"){HM.form=null;render();return;}
    const f=HM.form;if(!f||!p)return;
    if(ds.hm==="salvar"&&(!f.n||!f.dia||f.dia>t)){T.toast("Escolha a carinha e um dia até hoje.");return;}
    S.busy=true;
    try{await humorGravar(f.dia,ds.hm==="apagar"?null:{n:f.n,e:f.e,t:String(f.t||"").trim()});HM.form=null;HM.mes=mesDe(f.dia);T.toast(ds.hm==="apagar"?"Registro apagado.":"Humor registrado.");}
    catch(_){T.toast("Não consegui salvar. Confira a internet e tente de novo.");}
    S.busy=false;render();return;
  }
  if(ds.ativ){
    if(ds.ativ===S.ativTab)return;
    if(S.dirty){T.toast(SALVE_CFG);return;}
    S.ativTab=ds.ativ;S.draft=null;S.confirm=null;S.importing=null;
    if(ds.ativ==="resumo")await refresh();else render();return;
  }
  if(ds.tab||ds.act==="edit-patient"){
    const tab=ds.tab||"acesso";
    if(S.dirty&&tab!==S.tab){T.toast(SALVE_CFG);return;}
    S.tab=tab;S.confirm=null;S.importing=null;
    // como o antigo Resumo: abrir a trilha dela busca as marcações mais recentes
    if(tab==="caso"&&window.TrilhaCase.section()==="ativacao")await refresh();else render();return;
  }
  if(ds.act==="aniv-ok"){window.TrilhaAniversarios.dispensar();const av=document.getElementById("an-aviso");if(av)av.remove();return;}
  if(ds.act==="aniv-abrir"){abrirPaciente(ds.arg);return;}
  if(FERRAMENTAS.some(([k])=>k===ds.act)){
    if(S.dirty){T.toast(SALVE_CFG);return;}
    if(!S.lib&&window.TrilhaCase.pending())window.TrilhaCase.flush();
    S.lib=S.lib===ds.act&&!S.secretaria?false:ds.act;S.creating=false;render();marcarEndereco();window.scrollTo(0,0);return;
  }
  if(ds.act==="tema"){
    const id=T.temaValido(ds.arg);if(id===S.tema||S.busy)return;
    S.tema=T.aplicarTema(id);iconeDaAba();S.busy=true;render();
    const falhas=await salvarTema(id);S.busy=false;render();
    T.toast(falhas?"Mudei aqui, mas não consegui salvar em tudo. Confira a internet e escolha de novo."
      :"Paleta "+T.TEMAS[id].nome+" aplicada"+(S.patients.length?". O app das pacientes muda na próxima vez que abrirem.":"."));
    return;
  }
  if(ds.act==="new"){if(S.dirty){T.toast(SALVE_CFG);return;}S.lib=false;S.creating=true;render();window.scrollTo(0,0);return;}
  if(ds.act==="cancel-new"){S.creating=false;render();return;}
  if(ds.act==="refresh"){await refresh();loadAniv();T.toast("Atualizado");return;}
  if(ds.act==="logout"){
    if(window.TrilhaCase.pending()){T.toast("Salvando a formulação antes de sair…");await window.TrilhaCase.flush();if(window.TrilhaCase.pending()){T.toast("Não consegui salvar a formulação. Confira a internet antes de sair.");return;}}
    await sb.auth.signOut();location.reload();return;
  }
  if(ds.act==="copy"){
    const an=ds.arg==="an",link=an?anamneseLink(p):patientLink(p);
    try{await navigator.clipboard.writeText(link);T.toast(an?"Link da anamnese copiado":"Link copiado");}
    catch(_){const r=document.createRange();r.selectNodeContents(document.getElementById(an?"alink":"plink"));const s=getSelection();s.removeAllRanges();s.addRange(r);T.toast("Selecionei o link. Copie com Ctrl+C.");}
    return;
  }
  if(ds.act==="phone"){
    const el=document.getElementById("phone"),tel=normPhone(el.value);
    if(tel===null){T.toast(PHONE_ERR);el.focus();return;}
    if((tel||null)===(p.telefone||null)){el.value=fmtPhone(tel);T.toast(tel?"Esse já é o celular salvo":"Nenhum celular salvo");return;}
    S.busy=true;const ok=await savePatient({telefone:tel||null},tel?"Celular salvo. O WhatsApp agora abre direto a conversa com ela.":"Celular apagado");S.busy=false;
    if(ok)render();return;
  }
  if(ds.act==="rename"){const v=document.getElementById("rename").value.trim();if(v){await savePatient({name:v},"Nome salvo");render();}return;}
  if(ds.test){T.celebrate(ds.test);return;}
  if(ds.ask){S.confirm=ds.ask;render();return;}
  if(ds.confirm==="no"){S.confirm=null;render();return;}
  if(ds.confirm==="reset"){
    S.busy=true;
    await savePatient({point_offset:-T.rawPoints(p.config,S.days),celebrated:{}},"Ciclo recomeçado. Pontos zerados.");
    S.busy=false;S.confirm=null;render();return;
  }
  if(ds.confirm==="token"){
    S.busy=true;
    const {data,error}=await sb.rpc("new_patient_token");
    if(error)T.toast("Não consegui gerar o código: "+error.message);
    else await savePatient({token:data},"Código trocado. Envie o link novo para ela.");
    S.busy=false;S.confirm=null;render();return;
  }
  if(ds.confirm==="delete"){
    S.busy=true;
    const {error}=await sb.from("patients").delete().eq("id",p.id);
    S.busy=false;S.confirm=null;
    if(error){T.toast("Não consegui excluir: "+error.message);return;}
    T.toast("Paciente excluída");S.current=null;S.tab="caso";S.vista="lista";await refresh();marcarEndereco();loadAniv();return;
  }
  if(ds.adj){
    const n=Math.round(Number(document.getElementById("adj").value)||0)*Number(ds.adj);if(!n)return;
    S.busy=true;await savePatient({point_offset:(p.point_offset||0)+n},(n>0?"Somados ":"Subtraídos ")+Math.abs(n)+" pontos");S.busy=false;render();return;
  }
  if(ds.add){
    if(ds.add==="rw")S.draft.rewards.push({id:uid("r"),name:"Novo reforçador",points:30});
    else S.draft.activities.push({id:uid("a"),name:"Nova atividade",suds:null});
    S.dirty=true;render();return;
  }
  if(ds.delRw){S.draft.rewards.splice(Number(ds.delRw),1);S.dirty=true;render();return;}
  if(ds.delAc){S.draft.activities.splice(Number(ds.delAc),1);S.dirty=true;render();return;}
  if(ds.importOpen!=null){S.importing=ds.importOpen||null;render();const t=document.getElementById("import-text");if(t)t.focus();return;}
  if(ds.import){
    const rows=parseLines(document.getElementById("import-text").value);
    if(!rows.length){T.toast("Cole pelo menos uma linha.");return;}
    rows.forEach(x=>{
      if(ds.import==="rw")S.draft.rewards.push({id:uid("r"),name:x.name,points:x.num&&x.num>0?x.num:30});
      else S.draft.activities.push({id:uid("a"),name:x.name,suds:x.num==null?null:Math.min(100,x.num)});
    });
    sortDraft();S.importing=null;S.dirty=true;render();T.toast(rows.length+" itens adicionados. Confira e salve.");return;
  }
  if(ds.draft==="discard"){S.draft=null;S.dirty=false;render();return;}
  if(ds.draft==="save"){
    const d=S.draft;
    const config={
      celebration:d.celebration||"auto",
      rewards:d.rewards.map(r=>({id:r.id,name:String(r.name).trim()||"Reforçador",points:Math.max(1,Math.round(Number(r.points)||1))})).sort(T.byPoints),
      activities:d.activities.map(a=>{
        const suds=a.suds===""||a.suds==null||isNaN(Number(a.suds))?null:Math.max(0,Math.min(100,Number(a.suds)));
        const old=p.config.activities.find(x=>x.id===a.id);
        // se o SUDS previsto mudou (ex.: psicóloga baixando a meta 100 → 75 → 50 conforme a
        // exposição avança), guarda o valor anterior com a data -- essa "escadinha" aparece
        // depois em Ativação comportamental, junto da evolução real relatada pela paciente.
        let sudsHistory=old&&Array.isArray(old.sudsHistory)?old.sudsHistory:[];
        if(old&&old.suds!==suds){
          if(!sudsHistory.length&&old.suds!=null)sudsHistory=[{date:null,value:old.suds}];
          sudsHistory=[...sudsHistory,{date:T.todayKey(),value:suds}];
        }
        return {id:a.id,name:String(a.name).trim()||"Atividade",suds,...(sudsHistory.length?{sudsHistory}:{})};
      }).sort(T.bySuds),
      // as cartas liberadas no app (Cartas de intimidade) e o que aparece lá não passam por esta tela: seguem como estão
      ...(p.config.cartas?{cartas:p.config.cartas}:{}),
      ...(p.config.trilha===true||p.config.trilha===false?{trilha:p.config.trilha}:{}),
      ...(p.config.humor?{humor:true}:{}),
      ...(p.config.mascote?{mascote:true}:{}),
      ...(p.config.escalas?{escalas:p.config.escalas}:{}),
      ...(p.config.exercicios?{exercicios:p.config.exercicios}:{}),
      ...(p.config.materiais?{materiais:p.config.materiais}:{}),
      ...(p.config.modelo?{modelo:p.config.modelo}:{})
    };
    // um reforçador que ficou mais caro (ou sumiu) volta a poder ser comemorado dessa vez em diante;
    // nunca AUMENTA a contagem aqui — se baratear e passar a valer mais vezes, quem faz o app da
    // paciente perceber e comemorar é o próprio app dela, não o painel
    const total=T.totalPoints(config,S.days,p.point_offset);
    const celebrated={};
    for(const id in (p.celebrated||{})){
      const r=config.rewards.find(x=>x.id===id);
      if(!r)continue;
      const allowed=T.rewardCycle(r,total).times;
      const n=Math.min(p.celebrated[id]||0,allowed);
      if(n>0)celebrated[id]=n;
    }
    S.busy=true;
    const ok=await savePatient({config,celebrated},"Alterações salvas. O app dela atualiza na próxima vez que abrir.");
    S.busy=false;
    if(ok){S.draft=null;S.dirty=false;}
    render();return;
  }
});

document.addEventListener("input",e=>{
  const t=e.target;
  if(!S.draft)return;
  if(t.dataset.rw!=null)S.draft.rewards[Number(t.dataset.rw)][t.dataset.f]=t.value;
  else if(t.dataset.ac!=null)S.draft.activities[Number(t.dataset.ac)][t.dataset.f]=t.value;
  else if(t.id==="celeb")S.draft.celebration=t.value;
  else return;
  if(!S.dirty){
    const id=t.id,pos=t.selectionStart;
    markDirty();
    const el=document.getElementById(id);
    if(el){el.focus();try{if(el.type==="text")el.setSelectionRange(pos,pos);}catch(_){}}
  }
});

document.addEventListener("input",e=>{if(e.target.id==="hm-t"&&HM.form)HM.form.t=e.target.value;});
document.addEventListener("change",async e=>{
  if(e.target.id==="app-humor"){
    const p=cur(),on=e.target.checked;if(!p)return;
    const {humor:_h,...resto}=p.config;
    if(await savePatient({config:on?{...resto,humor:true}:resto},on?"Diário do humor liberado: ela vê a aba Humor no app.":"O Diário do humor saiu do app dela. O que ela já registrou continua aqui."))render();
    else e.target.checked=!on;
    return;
  }
  if(e.target.id==="app-mascote"){
    const p=cur(),on=e.target.checked;if(!p)return;
    const {mascote:_m,...resto}=p.config;
    if(await savePatient({config:on?{...resto,mascote:true}:resto},on?"Mascote liberado: aparece no app dela.":"O mascote saiu do app dela."))render();
    else e.target.checked=!on;
    return;
  }
  if(e.target.id==="hm-dia"){if(HM.form){HM.form.dia=e.target.value;const x=S.humor[e.target.value];if(x){HM.form.n=x.n;HM.form.e=[...x.e];HM.form.t=x.t;}render();}return;}
  if(e.target.id==="app-trilha"){
    const p=cur(),on=e.target.checked;if(!p)return;
    if(await savePatient({config:{...p.config,trilha:on}},on?"Atividades e Reforçadores aparecem no app dela.":"Atividades e Reforçadores saíram do app dela."))render();
    else e.target.checked=!on;
    return;
  }
  // terminou de digitar pontos ou SUDS: a linha vai para o lugar dela na ordem crescente, sem perder o foco
  const f=e.target.dataset&&e.target.dataset.f;
  if(S.draft&&(f==="points"||f==="suds")){
    setTimeout(()=>{
      if(!S.draft)return;
      const a=document.activeElement,id=a&&a.id;
      sortDraft();render();
      const el=id&&document.getElementById(id);if(el)el.focus();
    },0);
    return;
  }
  if(e.target.id==="patient-select"){
    if(S.dirty){T.toast("Salve ou descarte as alterações antes de trocar de paciente.");e.target.value=S.current;return;}
    S.current=e.target.value;S.draft=null;S.confirm=null;S.importing=null;
    try{await loadDays();}catch(_){T.toast("Não consegui carregar o histórico.");}
    render();
  }
});

document.addEventListener("submit",async e=>{
  if(e.target.id==="login-form"){
    e.preventDefault();
    const btn=document.getElementById("login-btn"),er=document.getElementById("login-error");
    btn.disabled=true;er.hidden=true;
    const {error}=await sb.auth.signInWithPassword({email:document.getElementById("email").value.trim(),password:document.getElementById("password").value});
    btn.disabled=false;
    if(error){er.hidden=false;er.textContent="E-mail ou senha incorretos.";return;}
    showMain();
  }
  if(e.target.id==="fx-hor-form"){
    e.preventDefault();const p=cur();if(!p)return;
    const inicio=document.getElementById("fx-hor-inicio").value,hora=document.getElementById("fx-hor-hora").value||null,frequencia=document.getElementById("fx-hor-freq").value;
    if(!inicio){T.toast("Escolha a data da primeira sessão: é ela que dá o dia da semana.");return;}
    S.busy=true;let error;try{({error}=await sb.from("agenda_horarios").upsert({patient_id:p.id,frequencia,inicio,hora},{onConflict:"patient_id"}));}catch(x){error=x;}S.busy=false;
    if(error){T.toast("Não consegui salvar. Confira a internet e tente de novo.");return;}
    S.horEdit=false;await loadHorarios();render();T.toast("Horário salvo: "+horarioTxt(p.id)+".");return;
  }
  if(e.target.id==="new-form"){
    e.preventDefault();
    const name=document.getElementById("new-name").value.trim();if(!name)return;
    const np=document.getElementById("new-phone"),tel=np?normPhone(np.value):"";
    if(tel===null){T.toast(PHONE_ERR);np.focus();return;}
    const config={...(document.getElementById("new-template").checked?JSON.parse(JSON.stringify(T.DEFAULT_CONFIG)):T.EMPTY_CONFIG),tema:S.tema};
    S.busy=true;
    const {data,error}=await sb.from("patients").insert({name,config,...(tel?{telefone:tel}:{})}).select("id").single();
    S.busy=false;
    if(error){T.toast("Não consegui criar: "+error.message);return;}
    S.creating=false;S.vista="ficha";S.current=data.id;S.tab="caso";S.ativTab="config";S.draft=null;window.TrilhaCase.setSection("ativacao");
    await refresh();marcarEndereco();T.toast("Paciente criada. Cadastre os reforçadores e as atividades.");
  }
});

document.addEventListener("visibilitychange",()=>{
  if(document.visibilityState==="visible"&&!document.getElementById("main").hidden&&!S.dirty&&!S.lib&&S.tab==="caso"&&["ativacao","humor"].includes(window.TrilhaCase.section()))refresh();
});

/* ---------- início ---------- */
async function showMain(){
  document.getElementById("login").hidden=true;
  document.getElementById("main").hidden=false;
  try{const {data}=await sb.auth.getUser();const md=data&&data.user&&data.user.user_metadata||{};S.tema=T.aplicarTema(md.tema);
    S.arq=new Set(Array.isArray(md.arquivados)?md.arquivados.map(String):[]);}catch(_){}
  document.getElementById("rail").hidden=false;document.getElementById("abas").hidden=false;document.getElementById("pv-toggle").hidden=false;document.getElementById("fundo-toggle").hidden=false;
  document.body.classList.add("com-rail");document.body.classList.toggle("menu-recolhido",menuRecolhido());setPrivado(privado());marcarFundo();
  // secretária de alguma psicóloga? então só a Agenda e o Financeiro dela
  const c=await contextoSecretaria();
  if(c){S.secretaria={dono:c.dono,fin:c.fin||{}};document.getElementById("pv-toggle").hidden=true;S.patients=(c.pacientes||[]).map(p=>({...p,config:T.normConfig({}),token:"",point_offset:0,celebrated:{}}));ordenar();S.lib="agenda";render();return;}
  await refresh();
  // endereço com a ficha de uma paciente (recarregou a página, ou voltou pelo navegador): abre direto nela
  await irDoEndereco();
  loadCota();
  loadAniv();
}
sb.auth.getSession().then(({data})=>{
  if(data&&data.session)showMain();
  else document.getElementById("login").hidden=false;
});
})();
