/* App da paciente: sem login. Acessa o banco só pelas funções patient_* com o código do link. */
(function(){
"use strict";
const T=window.Trilha,CFG=window.TRILHA_CONFIG;
const K_TOKEN="trilha.token",K_CACHE="trilha.cache",K_PENDING="trilha.pending",K_PENDING_CEL="trilha.pendingCelebrated",K_CARTAS="trilha.cartas",K_PENDING_HUMOR="trilha.pendingHumor";
// humor "só para mim": o texto fica só neste celular; questionário: rascunho e respostas que faltam enviar
// mascote: nome, cor e a última fase que ela já viu (para comemorar quando ele cresce) ficam só neste celular
const K_MASCOTE="trilha.mascote";
const K_HUMOR_PRIV="trilha.humorPrivado",K_ESC_RASCUNHO="trilha.escRascunho",K_PENDING_ESC="trilha.pendingEscalas",K_PENDING_EX="trilha.pendingExercicios";

const S={
  token:null,name:"",config:T.normConfig(T.EMPTY_CONFIG),days:{},realidade:{},offset:0,celebrated:{},
  loaded:false,tab:"hoje",viewDate:T.todayKey(),pending:{},online:true,
  humor:{},pendingHumor:{},hmDia:T.todayKey(),hmDraft:null, // Diário do humor: registros por dia, o que falta enviar e o que ela está escolhendo
  escalas:{},pendingEsc:{},escPasso:{},escObrigada:false,escApoio:false,
  mscFrase:0,mscAberto:false,
  exercicios:{},pendingEx:[],exAberto:null,exDraft:{} // Exercícios: os registros dela, o que falta enviar, o exercício aberto e o que ela está preenchendo // Questionário: último dia respondido de cada escala, o que falta enviar, em que pergunta ela está
};
const privGet=k=>(lsGet(K_HUMOR_PRIV,{})||{})[k]||"";
function privSet(k,t){const o=lsGet(K_HUMOR_PRIV,{})||{};if(t)o[k]=t;else delete o[k];lsSet(K_HUMOR_PRIV,o);}
/* Questionário: o que a psicóloga pediu e ela ainda não respondeu (resposta do dia do pedido em diante vale) */
function escPendentes(){
  // também as que repetem: voltam quando passa o intervalo desde a última resposta
  return (S.config.escalas||[]).filter(e=>{const ult=S.pendingEsc[e.id]?T.todayKey():S.escalas[e.id];return T.escalaPendente(e,ult);});
}
const escRascunho=id=>{const o=lsGet(K_ESC_RASCUNHO,{})||{},r=o[id];const n=T.ESCALAS[id].itens.length;return Array.isArray(r)&&r.length===n?r:Array(n).fill(null);};
function escSalvaRascunho(id,r){const o=lsGet(K_ESC_RASCUNHO,{})||{};if(r)o[id]=r;else delete o[id];lsSet(K_ESC_RASCUNHO,o);}
const normHumores=o=>{const out={};for(const k in (o||{})){const h=T.normHumor(o[k]);if(h)out[k]=h;}return out;};
// o que ainda não foi enviado vale mais que o servidor (null = ela apagou o registro do dia)
function comPendentesHumor(base){const out={...base};for(const k in S.pendingHumor){if(S.pendingHumor[k])out[k]=S.pendingHumor[k];else delete out[k];}return out;}

/* ---------- armazenamento local ---------- */
function lsGet(k,fb){try{const v=localStorage.getItem(k);return v==null?fb:JSON.parse(v);}catch(e){return fb;}}
function lsSet(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch(e){}}
function cacheState(){lsSet(K_CACHE,{token:S.token,name:S.name,config:S.config,days:S.days,realidade:S.realidade,humor:S.humor,escalas:S.escalas,exercicios:S.exercicios,offset:S.offset,celebrated:S.celebrated});}

/* ---------- Supabase (REST/RPC) ---------- */
async function rpc(fn,args){
  const headers={"apikey":CFG.SUPABASE_ANON_KEY,"Content-Type":"application/json"};
  // a chave "anon" antiga é um JWT e também vai no Authorization; a nova "publishable" (sb_publishable_…) não
  if(CFG.SUPABASE_ANON_KEY.startsWith("eyJ"))headers.Authorization="Bearer "+CFG.SUPABASE_ANON_KEY;
  const r=await fetch(CFG.SUPABASE_URL.replace(/\/+$/,"")+"/rest/v1/rpc/"+fn,{
    method:"POST",
    headers,
    body:JSON.stringify(args)
  });
  if(!r.ok)throw new Error("HTTP "+r.status);
  return r.json();
}

async function load(){
  const st=await rpc("patient_state",{p_token:S.token});
  if(!st)return false;
  S.name=st.name||"";S.config=T.normConfig(st.config);S.offset=st.offset||0;T.aplicarTema(S.config.tema);
  // se um salvamento de comemoração anterior não chegou a confirmar (app fechado rápido demais,
  // sem internet etc.), o que temos guardado localmente é mais confiável que o servidor -- senão
  // a mesma comemoração reaparece toda vez que o app recarrega, mesmo já tendo sido vista.
  const pendingCel=lsGet(K_PENDING_CEL,null);
  S.celebrated=pendingCel!==null?pendingCel:(st.celebrated||{});
  S.days=Object.assign({},st.days||{},pendingDays());
  S.realidade=Object.assign({},st.realidade||{},pendingRealidade());
  S.humor=comPendentesHumor(normHumores(st.humor));
  S.escalas=st.escalas&&typeof st.escalas==="object"?st.escalas:{};
  S.exercicios=st.exercicios&&typeof st.exercicios==="object"?st.exercicios:{};
  S.loaded=true;cacheState();
  trySaveCelebrated();
  return true;
}
function pendingDays(){const out={};for(const k in S.pending)out[k]=S.pending[k].done;return out;}
function pendingRealidade(){const out={};for(const k in S.pending)out[k]=S.pending[k].realidade;return out;}

let flushing=false;
async function flush(){
  if(flushing)return;flushing=true;
  try{
    for(const k of Object.keys(S.pending)){
      const entry=S.pending[k];
      const ok=await rpc("patient_set_day",{p_token:S.token,p_day:k,p_done:entry.done,p_realidade:entry.realidade});
      if(ok===false)throw new Error("token");
      if(S.pending[k]===entry)delete S.pending[k];
      lsSet(K_PENDING,S.pending);
    }
    for(const k of Object.keys(S.pendingHumor)){
      const h=S.pendingHumor[k];
      try{const ok=await rpc("patient_set_humor",{p_token:S.token,p_day:k,p_humor:h});if(ok===false)throw new Error("token");}
      catch(e){if(!/^HTTP 4/.test(e.message))throw e;} // recusado pelo banco (diário fechado, dia antigo): não adianta tentar de novo
      if(S.pendingHumor[k]===h)delete S.pendingHumor[k];
      lsSet(K_PENDING_HUMOR,S.pendingHumor);
    }
    for(const id of Object.keys(S.pendingEsc)){
      const r=S.pendingEsc[id];
      try{const ok=await rpc("patient_responder_escala",{p_token:S.token,p_escala:id,p_respostas:r});if(ok===false)throw new Error("token");S.escalas={...S.escalas,[id]:T.todayKey()};}
      catch(e){if(!/^HTTP 4/.test(e.message)||/^HTTP 404/.test(e.message))throw e;} // recusado (a psicóloga tirou o pedido): não adianta tentar de novo; 404 = função ainda não existe no banco, guarda e tenta depois
      if(S.pendingEsc[id]===r)delete S.pendingEsc[id];
      lsSet(K_PENDING_ESC,S.pendingEsc);cacheState();
    }
    while(S.pendingEx.length){
      const x=S.pendingEx[0];
      try{const ok=await rpc("patient_registrar_exercicio",{p_token:S.token,p_exercicio:x.id,p_dados:x.dados});if(ok===false)throw new Error("token");}
      catch(e){if(!/^HTTP 4/.test(e.message)||/^HTTP 404/.test(e.message))throw e;} // liberação retirada: descarta; 404 = função ainda não existe, tenta depois
      S.pendingEx.shift();lsSet(K_PENDING_EX,S.pendingEx);
    }
    S.online=true;
  }catch(e){S.online=false;}
  flushing=false;renderSync();
  if((Object.keys(S.pending).length||Object.keys(S.pendingHumor).length||Object.keys(S.pendingEsc).length||S.pendingEx.length)&&S.online)flush(); // marcou mais algo durante o envio
}

/* ---------- notificações ---------- */
let swReg=null;
async function notify(title,body,inApp){
  if(inApp!==false)T.toast(body);
  try{
    if(!("Notification" in window)||Notification.permission!=="granted")return;
    if(document.visibilityState==="visible"&&!isStandalone())return; // no navegador aberto, o aviso na tela basta
    const reg=swReg||await navigator.serviceWorker.ready;
    reg.showNotification(title,{body,icon:"icons/icon-192.png",badge:"icons/icon-192.png",tag:"trilha-"+title,renotify:true});
  }catch(e){}
}
function isStandalone(){return matchMedia("(display-mode: standalone)").matches||navigator.standalone===true;}

/* ---------- conquistas ---------- */
let queue=[],showing=false;
/* Chamada depois de qualquer marcação ou desmarcação. Reforçador é reusável: a cada "points"
   pontos ela ganha de novo (não é um troféu de uma vez só). "celebrated[id]" guarda quantas vezes
   já foi comemorado; se o total real (T.rewardCycle) passou disso, comemora a diferença — inclusive
   mais de uma vez de uma vez só, se ela pulou dois patamares juntos. Se uma correção baixar o total,
   o número também baixa (sem comemorar negativo), pra poder comemorar nesse valor de novo depois. */
function checkRewards(){
  if(!S.loaded)return;
  const total=T.totalPoints(S.config,S.days,S.offset);
  const celebrated={...S.celebrated};
  const fresh=[]; // só o que ESTA chamada descobriu de novo, pra não reavisar o que já estava na fila
  let changed=false;
  T.sortedRewards(S.config).forEach(r=>{
    const times=T.rewardCycle(r,total).times;
    const had=celebrated[r.id]||0;
    if(times>had){for(let i=had;i<times;i++){queue.push(r);fresh.push(r);}}
    if(times!==had){celebrated[r.id]=times;changed=true;}
  });
  if(!changed)return;
  S.celebrated=celebrated;cacheState();
  saveCelebrated(celebrated);
  fresh.forEach(r=>notify("Reforçador conquistado!","Você conquistou: "+r.name+". Parabéns!",false)); // na tela, o cartão de parabéns já avisa
  runQueue();
}
function saveCelebrated(celebrated){lsSet(K_PENDING_CEL,celebrated);trySaveCelebrated();}
let celebratedSaving=false;
async function trySaveCelebrated(){
  if(celebratedSaving)return;
  const pending=lsGet(K_PENDING_CEL,null);
  if(pending===null)return;
  celebratedSaving=true;
  const snapshot=JSON.stringify(pending);
  try{
    await rpc("patient_set_celebrated",{p_token:S.token,p_celebrated:pending});
    if(JSON.stringify(lsGet(K_PENDING_CEL,null))===snapshot)lsSet(K_PENDING_CEL,null);
  }catch(e){}
  celebratedSaving=false;
}
function runQueue(){
  if(showing||!queue.length)return;
  showing=true;const r=queue.shift();
  const box=document.getElementById("toasts");if(box)box.replaceChildren(); // o "falta pouco" já não vale
  const m=document.getElementById("modal");
  m.innerHTML='<div class="modal" role="dialog" aria-modal="true" aria-labelledby="mt"><div class="modal-card">'+
    '<span class="medal">Reforçador conquistado</span><h2 id="mt"></h2>'+
    '<p class="muted" style="margin:0">Você chegou a '+r.points+' pontos. Aproveite, você mereceu!</p>'+
    '<button class="btn" id="modal-ok" style="margin-top:8px">Oba!</button></div></div>';
  m.querySelector("#mt").textContent=r.name;
  const ok=m.querySelector("#modal-ok");ok.focus();
  ok.onclick=()=>{m.innerHTML="";showing=false;runQueue();};
  T.celebrate(T.pickStyle(S.config,r));
}
function nudgeAfterGain(){
  const n=T.nearest(S.config,T.totalPoints(S.config,S.days,S.offset));
  if(!n)return;
  const left=n.s.left===1?"Falta só 1 ponto":"Faltam só "+n.s.left+" pontos";
  notify("Falta pouco!",left+" para: "+n.r.name+". Só mais um pouco!");
}

/* ---------- avaliação de Realidade (como foi, na prática) ----------
   Chamada ao marcar uma atividade como feita. Se abrir, `after` só roda quando a pessoa responder
   ou pular — assim uma comemoração de reforçador não some por trás desta pergunta. Devolve false
   quando não deu para abrir (ex.: já tem outra coisa na tela), para o chamador seguir em frente. */
function openRealidadeSheet(day,id,after){
  const act=S.config.activities.find(a=>a.id===id);
  if(!act||!(S.days[day]||[]).includes(id))return false; // só faz sentido se ainda estiver marcada
  if(showing)return false; // não atrapalha uma comemoração já em andamento
  showing=true;
  const done=()=>{showing=false;if(after)after();};
  const cur=(S.realidade[day]||{})[id];
  const m=document.getElementById("modal");
  m.innerHTML='<div class="modal" role="dialog" aria-modal="true" aria-labelledby="rt"><div class="modal-card" style="text-align:left">'+
    '<span class="medal">Como foi, na prática?</span><h2 id="rt" style="font-size:20px">'+T.esc(act.name)+'</h2>'+
    '<div class="real-opts">'+T.REALIDADE_SCALE.map(o=>'<button class="real-opt'+(cur===o.v?" sel":"")+'" data-real-pick="'+o.v+'"><b>'+o.v+'</b><span>'+T.esc(o.label)+'</span></button>').join("")+'</div>'+
    '<button class="btn ghost" id="real-skip" style="margin-top:4px">Agora não</button></div></div>';
  m.querySelector("#real-skip").onclick=()=>{m.innerHTML="";done();};
  m.querySelectorAll("[data-real-pick]").forEach(btn=>btn.onclick=()=>{
    const v=Number(btn.dataset.realPick);
    const real={...(S.realidade[day]||{}),[id]:v};
    S.realidade={...S.realidade,[day]:real};
    const entry=S.pending[day]||{done:S.days[day]||[],realidade:S.realidade[day]||{}};
    S.pending[day]={done:entry.done,realidade:real};lsSet(K_PENDING,S.pending);cacheState();
    m.innerHTML="";render();flush();done();
  });
  return true;
}

/* ---------- instalação ---------- */
let deferredPrompt=null;
window.addEventListener("beforeinstallprompt",e=>{e.preventDefault();deferredPrompt=e;renderInstall();});
function renderInstall(){
  const box=document.getElementById("install");
  const parts=[];
  if(!isStandalone()){
    const ios=/iphone|ipad|ipod/i.test(navigator.userAgent);
    if(deferredPrompt)parts.push('<div class="btns"><span style="flex:1">Instale o app na tela inicial para abrir mais rápido.</span><button class="btn" data-install>Instalar</button></div>');
    else if(ios)parts.push('<span>Para instalar: toque em <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>. No iPhone, as notificações só funcionam com o app instalado.</span>');
  }
  if("Notification" in window&&Notification.permission==="default"&&(isStandalone()||!/iphone|ipad|ipod/i.test(navigator.userAgent)))
    parts.push('<div class="btns"><span style="flex:1">Quer receber um aviso quando faltar pouco para um reforçador?</span><button class="btn ghost" data-notif>Ativar avisos</button></div>');
  box.innerHTML=parts.length?'<div class="banner" style="display:flex;flex-direction:column;gap:8px">'+parts.join("")+'</div>':"";
}

/* ---------- telas ---------- */
const CHECK='<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="var(--accent-ink)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function renderSync(){
  const n=Object.keys(S.pending).length+Object.keys(S.pendingHumor).length+Object.keys(S.pendingEsc).length+S.pendingEx.length;
  document.getElementById("sync").textContent=n?(S.online?"Salvando…":"Sem internet. Suas marcações ficam guardadas e são enviadas quando a conexão voltar."):"";
}
/* ---------- Diário do humor (a psicóloga libera no painel): como ela se sentiu no dia ---------- */
function hmAtual(){
  const k=S.hmDia;
  if(!S.hmDraft||S.hmDraft.dia!==k){const x=S.humor[k];S.hmDraft={dia:k,n:x?x.n:null,e:x?[...x.e]:[],t:x?(x.p?privGet(k):x.t):"",priv:!!(x&&x.p)};}
  return S.hmDraft;
}
// o texto do registro salvo: o que está no banco ou, se ela guardou só para ela, o que está neste celular
const hmTexto=(k,x)=>x?(x.p?privGet(k):x.t):"";
const hmIgual=(a,b)=>!!a&&!!b&&a.n===b.n&&a.t===hmTexto(a.dia,b)&&!!a.priv===!!(b.p)&&a.e.length===b.e.length&&a.e.every(x=>b.e.includes(x));
function humorHTML(){
  const k=S.hmDia,t=T.todayKey(),f=hmAtual(),salvo=S.humor[k],ok=hmIgual(f,salvo);
  let tira="";for(let i=13;i>=0;i--){const d=T.shiftKey(t,-i),x=S.humor[d];
    tira+='<div class="hm-dia'+(d===k?" sel":"")+'" title="'+T.esc(T.dayLabel(d)+(x?": "+T.humorLabel(x.n):""))+'">'+(x?T.humorFace(x.n,22):'<span class="hm-vazio"></span>')+'<span>'+T.keyDate(d).getDate()+'</span></div>';}
  return '<div class="daybar"><button class="navbtn" data-hm-dia="-1" aria-label="Dia anterior" '+(k<=T.shiftKey(t,-6)?"disabled":"")+'>‹</button>'+
      '<div style="text-align:center"><h2>'+T.esc(T.dayLabel(k))+'</h2><div class="muted" style="font-size:14px">'+(salvo?"Registrado: "+T.esc(T.humorLabel(salvo.n).toLowerCase()):"Sem registro neste dia")+'</div></div>'+
      '<button class="navbtn" data-hm-dia="1" aria-label="Próximo dia" '+(k>=t?"disabled":"")+'>›</button></div>'+
    '<div class="panel hm-form"><h3 style="margin:0">Como você se sentiu?</h3>'+
      '<div class="hm-faces" role="radiogroup" aria-label="Como você se sentiu">'+T.HUMOR.map(([v,l])=>
        '<button type="button" class="hm-opc" role="radio" data-hm-n="'+v+'" aria-checked="'+(f.n===v)+'">'+T.humorFace(v,40)+'<span>'+l+'</span></button>').join("")+'</div>'+
      '<span class="eyebrow">Emoções (pode escolher mais de uma)</span><div class="hm-emocoes">'+T.EMOCOES.map(e=>
        '<button type="button" class="hm-chip opc" data-hm-e="'+T.esc(e)+'" aria-pressed="'+f.e.includes(e)+'">'+T.esc(e)+'</button>').join("")+'</div>'+
      '<label class="hm-t">O que aconteceu? (opcional)<textarea id="hm-t" rows="3" maxlength="600" placeholder="Uma situação, um pensamento, algo que ajudou…">'+T.esc(f.t)+'</textarea></label>'+
      '<label class="hm-priv"><input type="checkbox" id="hm-priv"'+(f.priv?'':' checked')+'> Minha psicóloga pode ler o que escrevi</label>'+
      (f.priv?'<p class="hint hm-priv-aviso">O que você escrever fica só neste celular. Ela vê a carinha e as emoções, e sabe que você escreveu algo só para você.</p>':'')+
      '<div class="btns"><button class="btn" data-hm-salvar'+(f.n&&!ok?"":" disabled")+'>'+(ok?"Salvo ✓":"Salvar")+'</button>'+
        (salvo?'<button class="btn ghost" data-hm-apagar>Apagar o registro do dia</button>':'')+'</div></div>'+
    '<div style="display:flex;flex-direction:column;gap:6px;margin-top:6px"><span class="eyebrow">Últimos 14 dias</span><div class="hm-tira">'+tira+'</div></div>';
}
function hmGuardar(h){
  const k=S.hmDia;
  // só para mim: o texto fica aqui (e não vai para o banco); sem texto, não há o que esconder
  if(h&&h.priv&&h.t){privSet(k,h.t);h={n:h.n,e:h.e,t:"",p:true};}
  else{privSet(k,"");if(h)h={n:h.n,e:h.e,t:h.t};}
  if(h)S.humor={...S.humor,[k]:h};else{const {[k]:_x,...resto}=S.humor;S.humor=resto;}
  S.pendingHumor={...S.pendingHumor,[k]:h};lsSet(K_PENDING_HUMOR,S.pendingHumor);cacheState();
  S.hmDraft=null;render();flush();
}

/* ---------- Cartas (a psicóloga libera no painel): uma por vez, toque para virar, setas para passar ---------- */
// fase, carta em que parou e ordem embaralhada ficam neste aparelho
let FC=null;
function fc(){if(!FC){const s=lsGet(K_CARTAS,null)||{};FC={fase:s.fase||"",i:s.i||{},ordem:s.ordem||{},virada:false};}return FC;}
function fcSave(){lsSet(K_CARTAS,{fase:FC.fase,i:FC.i,ordem:FC.ordem});}
function fcFase(){const c=S.config.cartas;return c.fases.find(x=>x.id===fc().fase)||c.fases[0];}
function fcLista(f){const o=fc().ordem[f.id]||[],pos=id=>{const k=o.indexOf(id);return k<0?1e6:k;};return [...f.cartas].sort((a,b)=>pos(a.id)-pos(b.id));}
function cartasHTML(){
  const c=S.config.cartas,f=fcFase(),n=c.fases.indexOf(f),lista=fcLista(f),max=lista.length-1,esc=T.esc;
  const i=Math.min(Math.max(0,fc().i[f.id]||0),max),k=lista[i],vir=FC.virada;FC.i[f.id]=i;
  return (c.fases.length>1?'<div class="fc-fases">'+c.fases.map(x=>'<button class="fc-fase" data-fc-fase="'+esc(x.id)+'" aria-pressed="'+(x===f)+'">'+esc(x.nome)+'<small>'+esc(x.quem)+'</small></button>').join("")+'</div>':'')+
    (f.sobre?'<p class="hint fc-sobre">'+esc(f.sobre)+'</p>':'')+
    '<div class="fc" data-fase="'+esc(f.id)+'">'+
      '<button class="fc-card'+(vir?" virada":"")+'" data-fc-virar aria-pressed="'+vir+'" aria-describedby="fc-pos"><span class="fc-in">'+
        '<span class="fc-verso" aria-hidden="'+vir+'"><span class="fc-logo">'+esc(c.nome)+'</span><span class="fc-fase-n">Fase '+(n+1)+'</span><span>'+esc(f.nome)+'</span><span class="fc-toque">Toque para virar</span></span>'+
        '<span class="fc-frente" aria-hidden="'+!vir+'"><b class="fc-tit">'+esc(k.titulo)+'</b><span class="fc-txt">'+esc(k.texto)+'</span>'+(k.dica?'<i class="fc-dica">'+esc(k.dica)+'</i>':'')+'</span>'+
      '</span></button>'+
      '<div class="fc-nav"><button class="navbtn" data-fc-ir="-1" aria-label="Carta anterior"'+(i?'':' disabled')+'>‹</button>'+
        '<span id="fc-pos" class="fc-pos">Carta '+(i+1)+' de '+lista.length+'</span>'+
        '<button class="navbtn" data-fc-ir="1" aria-label="Próxima carta"'+(i<max?'':' disabled')+'>›</button></div>'+
    '</div>'+
    '<div class="btns" style="justify-content:center"><button class="btn ghost" data-fc-embaralhar>Embaralhar</button></div>'+
    (c.regras.length?'<details class="panel fc-regras"><summary>Como usar</summary><ol>'+c.regras.map(r=>'<li>'+esc(r)+'</li>').join("")+'</ol></details>':'');
}
function fcIr(dir){
  const f=fcFase(),i=(fc().i[f.id]||0)+dir;
  if(i<0||i>=f.cartas.length)return;
  FC.i[f.id]=i;FC.virada=false;fcSave();render();
  const b=document.querySelector('[data-fc-ir="'+dir+'"]');(b&&!b.disabled?b:document.querySelector(".fc-card")).focus();
}
/* ---------- Questionário (a psicóloga pede no painel): uma pergunta por vez, as quatro respostas da escala ---------- */
function escalasHTML(){
  if(S.escObrigada)return '<div class="panel esc-fim"><h3>Obrigada!</h3><p>Suas respostas foram enviadas para a sua psicóloga.</p>'+
    (S.escApoio?'<div class="esc-apoio"><p><b>Se você está pensando em se machucar, você não precisa passar por isso sem apoio.</b> Fale com a sua psicóloga. Em uma crise, ligue <a href="tel:188">188</a> (CVV, 24 horas, gratuito) ou procure o pronto-socorro mais próximo.</p></div>':'')+
    '<div class="btns"><button class="btn" data-esc-ok>Fechar</button></div></div>';
  const e=escPendentes()[0];if(!e)return '<p class="muted" style="text-align:center">Nenhum questionário para responder agora.</p>';
  const E=T.ESCALAS[e.id],r=escRascunho(e.id),n=E.itens.length;
  let i=S.escPasso[e.id];if(i==null){i=r.findIndex(x=>x==null);if(i<0)i=n;}
  S.escPasso[e.id]=i;
  const feitas=r.filter(x=>x!=null).length,barra='<div class="esc-barra" role="progressbar" aria-valuemin="0" aria-valuemax="'+n+'" aria-valuenow="'+feitas+'"><i style="width:'+Math.round(feitas*100/n)+'%"></i></div>';
  if(i>=n){
    return '<div class="panel esc"><span class="eyebrow">'+T.esc(E.nome)+'</span>'+barra+'<h3>Pronto, você respondeu todas as '+n+' frases.</h3>'+
      '<p class="hint">Se quiser, volte e confira. Quando estiver tudo certo, envie.</p>'+
      '<div class="btns"><button class="btn" data-esc-enviar>Enviar respostas</button><button class="btn ghost" data-esc-ir="-1">Voltar</button></div></div>';
  }
  return '<div class="panel esc"><span class="eyebrow">'+T.esc(E.nome)+' · '+(i+1)+' de '+n+'</span>'+barra+
    (i===0?'<p class="hint">'+T.esc(E.instrucao)+'</p>':'')+
    '<h3 class="esc-frase">'+T.esc(E.itens[i])+'</h3>'+
    '<div class="esc-ops" role="radiogroup" aria-label="Quanto isso se aplicou a você '+T.esc(E.periodo)+'">'+E.opcoes.map(([v,l])=>
      '<button type="button" class="esc-op" role="radio" data-esc-op="'+v+'" aria-checked="'+(r[i]===v)+'"><b>'+v+'</b><span>'+T.esc(l)+'</span></button>').join("")+'</div>'+
    '<div class="btns"><button class="btn ghost" data-esc-ir="-1"'+(i?'':' disabled')+'>‹ Anterior</button>'+(r[i]!=null?'<button class="btn ghost" data-esc-ir="1">Próxima ›</button>':'')+'</div></div>';
}
function escResponder(v){
  const e=escPendentes()[0];if(!e)return;
  const r=escRascunho(e.id),i=S.escPasso[e.id]||0;r[i]=v;escSalvaRascunho(e.id,r);
  // próxima sem resposta (ou o fim)
  let j=r.findIndex((x,k)=>k>i&&x==null);if(j<0)j=r.findIndex(x=>x==null);S.escPasso[e.id]=j<0?r.length:j;
  render();const f=document.querySelector(".esc h3");if(f){f.setAttribute("tabindex","-1");f.focus({preventScroll:true});}
}
function escIr(d){const e=escPendentes()[0];if(!e)return;const n=T.ESCALAS[e.id].itens.length;S.escPasso[e.id]=Math.max(0,Math.min(n,(S.escPasso[e.id]||0)+d));render();}
function escEnviar(){
  const e=escPendentes()[0];if(!e)return;
  const r=T.respostasValidas(e.id,escRascunho(e.id));if(!r){T.toast("Falta responder alguma frase.");return;}
  S.pendingEsc={...S.pendingEsc,[e.id]:r};lsSet(K_PENDING_ESC,S.pendingEsc);escSalvaRascunho(e.id,null);delete S.escPasso[e.id];
  S.escObrigada=true;S.escApoio=!!(T.ESCALAS[e.id].apoio&&T.alertaEscala(e.id,r));render();flush();
}
/* ---------- Exercícios (a psicóloga libera no painel): leitura + o que ela registra; os registros voltam para a psicóloga ---------- */
const exDraft=()=>S.exDraft[S.exAberto]=S.exDraft[S.exAberto]||{};
const exData=iso=>{const d=new Date(iso);return isNaN(d)?"":d.toLocaleDateString("pt-BR",{day:"2-digit",month:"2-digit"})+" "+d.toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"});};
function exRegistros(id){
  const enviados=Array.isArray(S.exercicios[id])?S.exercicios[id]:[],fila=S.pendingEx.filter(x=>x.id===id).map(x=>({em:x.em,dados:x.dados,fila:true}));
  return [...fila.reverse(),...enviados];
}
/* Aba Materiais: o modelo cognitivo dela, os materiais da Biblioteca e os exercícios que a psicóloga liberou */
const temMateriais=()=>!!((S.config.exercicios||[]).length||(S.config.materiais||[]).length||(S.config.modelo&&S.config.modelo.itens.length));
function mcAppHTML(it){
  const esc=T.esc;
  return '<div class="btns"><button class="btn ghost" data-ex-voltar>‹ Materiais</button></div>'+
    '<div class="panel mca"><h3>'+esc(it.titulo||"Modelo cognitivo")+'</h3>'+
    '<p class="hint">Como uma situação vira pensamento, emoção e comportamento. E como isso volta a alimentar o ciclo.</p>'+
    '<ol class="mca-fluxo">'+T.MODELO_CAMPOS.map(([k,l],i)=>'<li class="mca-'+k+'"><span class="mca-rot">'+esc(l)+'</span><span class="mca-txt">'+(it[k]?esc(it[k]):'<i class="muted">—</i>')+'</span></li>').join("")+'</ol>'+
    '<p class="mca-volta">↺ O comportamento e a reação do corpo voltam a alimentar a emoção, o pensamento e a própria situação.</p></div>';
}
async function matAbrir(id){
  const m=(S.config.materiais||[]).find(x=>x.id===id);if(!m)return;
  const md=document.getElementById("modal"),esc=T.esc;
  const casca=c=>'<div class="modal" role="dialog" aria-modal="true" aria-labelledby="mat-t"><div class="modal-card mat-card" style="text-align:left"><h3 id="mat-t">'+esc(m.titulo)+'</h3>'+c+'<button class="btn ghost" data-mat-fechar style="margin-top:8px">Fechar</button></div></div>';
  md.innerHTML=casca('<p class="muted">Abrindo…</p>');
  let r=null;
  try{
    const headers={"apikey":CFG.SUPABASE_ANON_KEY,"Content-Type":"application/json"};
    if(CFG.SUPABASE_ANON_KEY.startsWith("eyJ"))headers.Authorization="Bearer "+CFG.SUPABASE_ANON_KEY;
    const res=await fetch(CFG.SUPABASE_URL.replace(/\/+$/,"")+"/functions/v1/material-paciente",{method:"POST",headers,body:JSON.stringify({token:S.token,doc:id})});
    if(res.ok)r=await res.json();else if(res.status===404)r={erro:"nao"};
  }catch(_){}
  if(!document.querySelector("#modal .mat-card"))return; // ela fechou enquanto carregava
  if(!r||!r.url){md.innerHTML=casca('<p>'+(r&&r.erro==="nao"?"Este material não está mais disponível. Fale com a sua psicóloga.":"Não consegui abrir agora. Confira a internet e tente de novo.")+'</p>');return;}
  const img=/^image\//.test(r.mime||"")||m.tipo==="img";
  md.innerHTML=casca(img?'<img class="mat-img" src="'+esc(r.url)+'" alt="'+esc(m.titulo)+'">':
    '<p class="hint">O PDF abre numa nova tela. Para voltar ao app, é só fechar ou voltar.</p><a class="btn" href="'+esc(r.url)+'" target="_blank" rel="noopener" data-mat-pdf>Abrir o PDF</a>');
  const a=md.querySelector("[data-mat-pdf]")||md.querySelector("[data-mat-fechar]");if(a)a.focus();
}
function exerciciosHTML(){
  const lib=(S.config.exercicios||[]).map(e=>T.EXERCICIOS[e.id]).filter(Boolean),esc=T.esc;
  const mcs=(S.config.modelo&&S.config.modelo.itens)||[],mats=S.config.materiais||[];
  if(S.exAberto&&S.exAberto.startsWith("mc:")){const it=mcs.find(x=>"mc:"+x.id===S.exAberto);if(it)return mcAppHTML(it);}
  const E=S.exAberto&&lib.find(x=>x.id===S.exAberto);
  const secao=(t,h)=>h?'<span class="eyebrow">'+t+'</span>'+h:'';
  if(!E)return '<p class="hint" style="text-align:center">Materiais que a sua psicóloga separou para você.</p>'+
    secao("Seu modelo cognitivo",mcs.length?'<div class="ex-lista">'+mcs.map(x=>'<button class="panel ex-item" data-ex-abrir="mc:'+esc(x.id)+'"><b>'+esc(x.titulo||"Modelo cognitivo")+'</b><span>'+esc(x.situacao||x.pensamento||"")+'</span><small>Para ler</small></button>').join("")+'</div>':'')+
    secao("Da sua psicóloga",mats.length?'<div class="ex-lista">'+mats.map(m=>'<button class="panel ex-item" data-mat-abrir="'+esc(m.id)+'"><b>'+esc(m.titulo)+'</b><small>'+(m.tipo==="img"?"Imagem":"PDF")+' · toque para abrir</small></button>').join("")+'</div>':'')+
    secao("Exercícios",lib.length?'<div class="ex-lista">'+lib.map(x=>{
      const n=exRegistros(x.id).length;
      return '<button class="panel ex-item" data-ex-abrir="'+esc(x.id)+'"><b>'+esc(x.nome)+'</b><span>'+esc(x.resumo)+'</span>'+(x.campos.length?'<small>'+(n?(n===1?"1 registro":n+" registros"):"Toque para começar")+'</small>':'<small>Para ler</small>')+'</button>';
    }).join("")+'</div>':'');
  const f=exDraft(),regs=exRegistros(E.id);
  const campo=c=>c.tipo==="sim"?'<div class="ex-campo"><span>'+esc(c.rot)+'</span><div class="ex-sim">'+[["1","Sim"],["0","Não"]].map(([v,l])=>'<button type="button" data-ex-sim="'+c.k+':'+v+'" aria-pressed="'+(f[c.k]===(v==="1"))+'">'+l+'</button>').join("")+'</div></div>'
    :c.tipo==="nota10"||c.tipo==="nota100"?'<label class="ex-campo"><span>'+esc(c.rot)+'</span><input type="number" inputmode="numeric" min="0" max="'+(c.tipo==="nota10"?10:100)+'" step="'+(c.tipo==="nota10"?1:10)+'" data-ex-campo="'+c.k+'" value="'+esc(f[c.k]==null?"":f[c.k])+'"></label>'
    :'<label class="ex-campo"><span>'+esc(c.rot)+'</span>'+(c.tipo==="longo"?'<textarea rows="3" maxlength="1500" data-ex-campo="'+c.k+'">'+esc(f[c.k]||"")+'</textarea>':'<input type="text" maxlength="300" data-ex-campo="'+c.k+'" value="'+esc(f[c.k]||"")+'">')+'</label>';
  return '<div class="btns"><button class="btn ghost" data-ex-voltar>‹ Materiais</button></div>'+
    '<div class="panel ex"><h3>'+esc(E.nome)+'</h3>'+E.texto.map(t=>'<p>'+esc(t)+'</p>').join("")+'</div>'+
    (E.campos.length?'<div class="panel ex-form"><h3>Novo registro</h3>'+E.campos.map(campo).join("")+'<p class="hint">O que você registra aqui vai para a sua psicóloga.</p><div class="btns"><button class="btn" data-ex-salvar>Salvar</button></div></div>'+
      (regs.length?'<div style="display:flex;flex-direction:column;gap:8px"><span class="eyebrow">Seus registros</span>'+regs.map(r=>'<div class="panel ex-reg"><small class="muted">'+esc(exData(r.em))+(r.fila?' · enviando…':'')+'</small>'+
        E.campos.filter(c=>r.dados[c.k]!=null&&r.dados[c.k]!=="").map(c=>'<p><b>'+esc(c.rot)+'</b><br>'+esc(T.valorCampo(c,r.dados[c.k]))+'</p>').join("")+'</div>').join("")+'</div>':''):'');
}
function exSalvar(){
  const id=S.exAberto,d=T.normRegistro(id,exDraft());
  if(!d){T.toast("Preencha pelo menos um campo.");return;}
  S.pendingEx=[...S.pendingEx,{id,dados:d,em:new Date().toISOString()}];lsSet(K_PENDING_EX,S.pendingEx);
  S.exDraft[id]={};render();T.toast("Registrado. Sua psicóloga vai ver.");flush();
}
/* ---------- Mascote (a psicóloga libera no painel) ---------- */
function mscDados(){const m=lsGet(K_MASCOTE,{})||{};return {nome:String(m.nome||"").trim().slice(0,20)||"Broto",cor:T.mascoteCor(m.cor),visto:Number.isInteger(m.visto)?m.visto:null};}
function mscSalva(p){lsSet(K_MASCOTE,{...(lsGet(K_MASCOTE,{})||{}),...p});}
function mscEstado(){
  // o que ainda não foi enviado também conta (ela marcou sem internet)
  const ex={...S.exercicios};S.pendingEx.forEach(x=>{(ex[x.id]=ex[x.id]?[...ex[x.id]]:[]).push({em:x.em||new Date().toISOString()});});
  const esc={...S.escalas};for(const k in S.pendingEsc)esc[k]=T.todayKey();
  return T.mascoteEstado(T.mascoteDias({days:S.days,humor:S.humor,escalas:esc,exercicios:ex}));
}
function renderMascote(){
  const box=document.getElementById("mascote");
  const ver=!!S.config.mascote&&S.tab!=="escalas"&&S.tab!=="cartas";
  box.hidden=!ver;if(!ver){box.innerHTML="";return;}
  const m=mscDados(),e=mscEstado(),fr=T.MASCOTE_FRASES[e.humor],frase=fr[S.mscFrase%fr.length];
  const humorTxt={feliz:"feliz",tranquilo:"tranquilo",cochilando:"cochilando"}[e.humor];
  box.innerHTML='<button type="button" class="msc-bt" data-msc-toque aria-label="Tocar no '+T.esc(m.nome)+'">'+T.mascoteSVG(e.fase,e.humor,m.cor,96,m.nome+", "+e.faseNome.toLowerCase()+", "+humorTxt)+'</button>'+
    '<div class="msc-txt"><div class="msc-nome"><b>'+T.esc(m.nome)+'</b><span class="msc-fase">'+T.esc(e.faseNome)+'</span></div>'+
    '<p class="msc-fala" aria-live="polite">'+T.esc(frase)+'</p>'+
    '<div class="msc-rodape"><span class="muted">'+(e.proxNome?(e.falta===1?"Falta 1 dia":"Faltam "+e.falta+" dias")+' com registro para virar '+T.esc(e.proxNome):"Já virou flor!")+'</span>'+
    '<button type="button" class="msc-link" data-msc-abrir>Cuidar</button></div></div>';
  // cresceu desde a última vez que ela viu? comemora (na primeira vez, só guarda)
  if(m.visto===null)mscSalva({visto:e.fase});
  else if(e.fase>m.visto){mscSalva({visto:e.fase});T.toast(m.nome+" cresceu: agora é "+e.faseNome.toLowerCase()+"!");T.celebrate("confete");}
  else if(e.fase<m.visto)mscSalva({visto:e.fase});
}
function mscAbrir(){
  const m=mscDados(),e=mscEstado(),md=document.getElementById("modal");
  md.innerHTML='<div class="modal" role="dialog" aria-modal="true" aria-labelledby="msc-t"><div class="modal-card msc-card" style="text-align:left">'+
    '<div style="text-align:center">'+T.mascoteSVG(e.fase,e.humor,m.cor,120,m.nome)+'</div>'+
    '<h3 id="msc-t">Cuidar do '+T.esc(m.nome)+'</h3>'+
    '<label class="msc-campo">Nome<input type="text" id="msc-nome" maxlength="20" value="'+T.esc(m.nome)+'" autocomplete="off"></label>'+
    '<div class="msc-campo"><span>Cor</span><div class="msc-cores" role="radiogroup" aria-label="Cor">'+Object.entries(T.MASCOTE_CORES).map(([id,c])=>
      '<button type="button" class="msc-cor" role="radio" data-msc-cor="'+id+'" aria-checked="'+(id===m.cor)+'" aria-label="'+T.esc(c.nome)+'" style="background:'+c.corpo+';border-color:'+c.borda+'"></button>').join("")+'</div></div>'+
    '<p class="hint">Ele cresce a cada dia em que você usa o app: marca uma atividade, registra o humor, faz um exercício. Se você ficar uns dias sem vir, ele só tira um cochilo. Nada se perde.</p>'+
    '<ol class="msc-fases">'+T.MASCOTE_FASES.map((f,i)=>'<li class="'+(i<e.fase?"ok":i===e.fase?"atual":"")+'"><b>'+T.esc(f[1])+'</b><span>'+(f[0]?f[0]+(f[0]>1?" dias":" dia"):"no começo")+'</span></li>').join("")+'</ol>'+
    '<p class="muted" style="font-size:14px;margin:0">Dias com registro até agora: <b>'+e.dias+'</b></p>'+
    '<button class="btn" data-msc-fechar style="margin-top:8px">Pronto</button></div></div>';
  S.mscAberto=true;md.querySelector("#msc-nome").focus();
}
function mscFechar(){
  const i=document.getElementById("msc-nome");if(i)mscSalva({nome:i.value.trim().slice(0,20)});
  document.getElementById("modal").innerHTML="";S.mscAberto=false;renderMascote();
  const b=document.querySelector("[data-msc-abrir]");if(b)b.focus();
}

function render(){
  const total=T.totalPoints(S.config,S.days,S.offset);
  // cada aba só quando a psicóloga liberou; nas Cartas, só as cartas (sem o placar)
  const trilha=T.temTrilha(S.config,S.days);
  const abas=[...(trilha?["hoje","premios"]:[]),...(S.config.humor?["humor"]:[]),...(S.config.cartas?["cartas"]:[]),...(escPendentes().length||S.escObrigada?["escalas"]:[]),...(temMateriais()?["exercicios"]:[])];
  document.querySelectorAll(".tab[data-tab]").forEach(b=>{b.hidden=!abas.includes(b.dataset.tab);});
  // aba que não está mais liberada: abre na primeira que estiver; se as atividades voltarem a aparecer, volta para o começo
  if(!abas.includes(S.tab)){S.tab=abas[0]||"hoje";S.autoTab=S.tab!=="hoje";}
  else if(S.autoTab&&trilha){S.tab="hoje";S.autoTab=false;}
  document.getElementById("tabs").hidden=abas.length<2; // uma aba só, ou nada: sem barra de abas
  ["score","nudge"].forEach(id=>{document.getElementById(id).style.display=trilha&&(S.tab==="hoje"||S.tab==="premios")?"":"none";});
  document.getElementById("hello").textContent=S.name?"Olá, "+S.name:"Programa de reforço";
  const TIT={hoje:"Atividades",premios:"Reforçadores",humor:"Como você está?",cartas:(S.config.cartas&&S.config.cartas.nome)||"Cartas",escalas:"Questionário",exercicios:"Materiais"};
  document.getElementById("titulo-aba").textContent=abas.length?TIT[S.tab]||"Organizer Clinica":"Organizer Clinica";
  document.getElementById("score").innerHTML=T.scoreHTML(S.config,S.days,S.offset);
  document.getElementById("nudge").innerHTML=T.nudgeHTML(S.config,total);
  document.querySelectorAll(".tab").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.tab===S.tab)));
  const v=document.getElementById("view");
  if(!abas.length){
    v.innerHTML='<p class="muted" style="text-align:center">Sua psicóloga ainda não liberou nada aqui.</p>';
  }else if(S.tab==="humor"){
    v.innerHTML=humorHTML();
  }else if(S.tab==="cartas"){
    v.innerHTML=cartasHTML();
  }else if(S.tab==="escalas"){
    v.innerHTML=escalasHTML();
  }else if(S.tab==="exercicios"){
    v.innerHTML=exerciciosHTML();
  }else if(S.tab==="premios"){
    v.innerHTML=T.rewardsHTML(S.config,total)+'<p class="hint">Você recebe um aviso quando faltar pouco: 5 pontos para reforçadores de até 99 pontos e 10 pontos para os de 100 ou mais.</p>';
  }else{
    const k=S.viewDate,t=T.todayKey(),done=new Set(S.days[k]||[]),acts=S.config.activities;
    const n=acts.filter(a=>done.has(a.id)).length;
    v.innerHTML='<div class="daybar"><button class="navbtn" data-day="-1" aria-label="Dia anterior" '+(k<=T.shiftKey(t,-6)?"disabled":"")+'>‹</button>'+
      '<div style="text-align:center"><h2>'+T.esc(T.dayLabel(k))+'</h2><div class="muted" style="font-size:14px">'+n+' de '+acts.length+' feitas · +'+n+' pts</div></div>'+
      '<button class="navbtn" data-day="1" aria-label="Próximo dia" '+(k>=t?"disabled":"")+'>›</button></div>'+
      '<p class="hint" style="text-align:center">Cada atividade feita vale 1 ponto. Toque para marcar.</p>'+
      (acts.length?'<div class="list">'+acts.map(a=>{
        const isDone=done.has(a.id),rv=(S.realidade[k]||{})[a.id];
        const chip=isDone?'<button class="real-chip'+(rv!=null?" set "+T.sudsClass(rv):"")+'" data-real="'+T.esc(a.id)+'">'+
          (rv!=null?T.esc(T.realidadeShort(rv)):"Como foi?")+'</button>':"";
        return '<div class="act'+(isDone?" done":"")+'"><button class="act-toggle" data-act="'+T.esc(a.id)+'" aria-pressed="'+isDone+'">'+
          '<span class="box">'+CHECK+'</span><span class="name">'+T.esc(a.name)+'</span>'+T.sudsChip(a.suds)+'</button>'+chip+'</div>';
      }).join("")+'</div>':
        '<p class="muted" style="text-align:center">Sua psicóloga ainda não cadastrou as atividades.</p>')+
      '<div style="display:flex;flex-direction:column;gap:6px;margin-top:6px"><span class="eyebrow">Últimos 7 dias</span>'+T.weekHTML(S.config,S.days,7)+'</div>';
  }
  renderMascote();renderSync();
  // trocou de aba: o título e o conteúdo entram suaves (como no protótipo)
  if(S.tabAnim!==S.tab){
    const primeira=S.tabAnim==null;S.tabAnim=S.tab;
    if(document.body.animate&&!matchMedia("(prefers-reduced-motion: reduce)").matches){
      const E="cubic-bezier(.2,.7,.2,1)",sobe=[{opacity:0,transform:"translateY(12px)"},{opacity:1,transform:"none"}];
      document.getElementById("titulo-aba").animate([{clipPath:"inset(0 0 100% 0)",transform:"translateY(30%)"},{clipPath:"inset(0 0 -20% 0)",transform:"none"}],{duration:600,easing:E});
      document.getElementById("view").animate(sobe,{duration:400,easing:E,delay:40,fill:"backwards"});
      if(primeira)["mascote","score"].forEach((id,i)=>{const el=document.getElementById(id);if(el&&!el.hidden)el.animate(sobe,{duration:500,easing:E,delay:80+i*60,fill:"backwards"});});
    }
  }
}

document.addEventListener("click",async e=>{
  const b=e.target.closest("button");if(!b)return;
  if(b.dataset.tab){S.tab=b.dataset.tab;S.autoTab=false;render();return;}
  if(b.hasAttribute("data-msc-toque")){S.mscFrase++;renderMascote();const n=document.querySelector("[data-msc-toque]");if(n){n.classList.add("pula");n.focus();}return;}
  if(b.hasAttribute("data-msc-abrir")){mscAbrir();return;}
  if(b.dataset.mscCor){mscSalva({cor:T.mascoteCor(b.dataset.mscCor)});const n=document.getElementById("msc-nome");const v=n?n.value:"";mscAbrir();const n2=document.getElementById("msc-nome");if(n2)n2.value=v;const c=document.querySelector('[data-msc-cor="'+b.dataset.mscCor+'"]');if(c)c.focus();return;}
  if(b.hasAttribute("data-msc-fechar")){mscFechar();return;}
  if(b.dataset.hmDia){const t=T.todayKey(),k=T.shiftKey(S.hmDia,Number(b.dataset.hmDia));if(k>t||k<T.shiftKey(t,-6))return;S.hmDia=k;S.hmDraft=null;render();return;}
  if(b.dataset.hmN){hmAtual().n=Number(b.dataset.hmN);render();return;}
  if(b.dataset.hmE){const f=hmAtual(),e=b.dataset.hmE;f.e=f.e.includes(e)?f.e.filter(x=>x!==e):[...f.e,e];render();return;}
  if(b.hasAttribute("data-hm-salvar")){const f=hmAtual();if(!f.n)return;hmGuardar({n:f.n,e:f.e.slice(0,10),t:String(f.t||"").trim().slice(0,600),priv:f.priv});T.toast("Registrado. Obrigada por contar como foi o seu dia.");return;}
  if(b.dataset.escOp!=null){escResponder(Number(b.dataset.escOp));return;}
  if(b.dataset.escIr){escIr(Number(b.dataset.escIr));return;}
  if(b.hasAttribute("data-esc-enviar")){escEnviar();return;}
  if(b.dataset.exAbrir){S.exAberto=b.dataset.exAbrir;render();window.scrollTo(0,0);return;}
  if(b.hasAttribute("data-ex-voltar")){S.exAberto=null;render();return;}
  if(b.dataset.exSim){const [k,v]=b.dataset.exSim.split(":");exDraft()[k]=v==="1";render();return;}
  if(b.hasAttribute("data-ex-salvar")){exSalvar();return;}
  if(b.dataset.matAbrir){matAbrir(b.dataset.matAbrir);return;}
  if(b.hasAttribute("data-mat-fechar")){document.getElementById("modal").innerHTML="";const v=document.querySelector("#view .ex-lista button");if(v)v.focus();return;}
  if(b.hasAttribute("data-esc-ok")){S.escObrigada=false;S.escApoio=false;render();return;}
  if(b.hasAttribute("data-hm-apagar")){hmGuardar(null);T.toast("Registro do dia apagado.");return;}
  if(b.hasAttribute("data-fc-virar")){
    FC.virada=!FC.virada;b.classList.toggle("virada",FC.virada);b.setAttribute("aria-pressed",FC.virada);
    b.querySelector(".fc-verso").setAttribute("aria-hidden",FC.virada);b.querySelector(".fc-frente").setAttribute("aria-hidden",!FC.virada);return;
  }
  if(b.dataset.fcIr){fcIr(Number(b.dataset.fcIr));return;}
  if(b.dataset.fcFase){fc().fase=b.dataset.fcFase;FC.virada=false;fcSave();render();return;}
  if(b.hasAttribute("data-fc-embaralhar")){
    const f=fcFase(),ids=f.cartas.map(x=>x.id);
    for(let i=ids.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[ids[i],ids[j]]=[ids[j],ids[i]];}
    FC.ordem[f.id]=ids;FC.i[f.id]=0;FC.virada=false;fcSave();render();T.toast("Cartas embaralhadas.");return;
  }
  if(b.dataset.day){
    const k=T.shiftKey(S.viewDate,Number(b.dataset.day)),t=T.todayKey();
    if(k<=t&&k>=T.shiftKey(t,-6)){S.viewDate=k;render();}
    return;
  }
  if(b.dataset.act){
    const k=S.viewDate,id=b.dataset.act,cur=new Set(S.days[k]||[]);
    const adding=!cur.has(id);adding?cur.add(id):cur.delete(id);
    S.days={...S.days,[k]:[...cur]};
    const realToday={...(S.realidade[k]||{})};
    if(!adding)delete realToday[id]; // desmarcou: a avaliação daquela vez não vale mais
    S.realidade={...S.realidade,[k]:realToday};
    S.pending[k]={done:[...cur],realidade:realToday};lsSet(K_PENDING,S.pending);cacheState();
    render();flush();
    if(adding){
      nudgeAfterGain();
      // pergunta como foi antes de comemorar, senão a comemoração (se houver) tomaria a tela
      if(!openRealidadeSheet(k,id,checkRewards))checkRewards();
    }else{
      checkRewards(); // pode ter caído abaixo de algum reforçador; libera a comemoração pra quando ela bater a meta de novo
    }
    return;
  }
  if(b.dataset.real){openRealidadeSheet(S.viewDate,b.dataset.real);return;}
  if(b.hasAttribute("data-install")&&deferredPrompt){deferredPrompt.prompt();try{await deferredPrompt.userChoice;}catch(_){}deferredPrompt=null;renderInstall();return;}
  if(b.hasAttribute("data-notif")){
    try{const p=await Notification.requestPermission();if(p==="granted")T.toast("Avisos ativados.");}catch(_){}
    renderInstall();return;
  }
});

// nas Cartas: setas do teclado passam a carta; no celular, arrastar para o lado
document.addEventListener("keydown",e=>{
  if(S.tab!=="cartas"||!S.config.cartas||document.getElementById("main").hidden||document.querySelector("#modal .modal-card"))return;
  if(e.target.closest&&e.target.closest("input,textarea,select"))return;
  if(e.key==="ArrowRight"||e.key==="ArrowLeft"){e.preventDefault();fcIr(e.key==="ArrowRight"?1:-1);}
});
let fcToque=null;
document.addEventListener("touchstart",e=>{fcToque=e.target.closest(".fc-card")&&e.touches.length===1?{x:e.touches[0].clientX,y:e.touches[0].clientY}:null;},{passive:true});
document.addEventListener("touchend",e=>{
  if(!fcToque)return;const t=e.changedTouches[0],dx=t.clientX-fcToque.x,dy=t.clientY-fcToque.y;fcToque=null;
  if(Math.abs(dx)>60&&Math.abs(dx)>2*Math.abs(dy)){e.preventDefault();fcIr(dx<0?1:-1);}
});

/* ---------- entrada ---------- */
function showCode(msg){
  document.getElementById("main").hidden=true;
  document.getElementById("code-screen").hidden=false;
  const er=document.getElementById("code-error");er.hidden=!msg;er.textContent=msg||"";
}
document.getElementById("code-form").addEventListener("submit",e=>{
  e.preventDefault();
  const v=document.getElementById("code-input").value.replace(/[^a-z0-9]/gi,"").toUpperCase();
  if(v.length<8){showCode("O código tem 12 letras e números. Confira e tente de novo.");return;}
  start(v);
});

async function start(token){
  const prev=lsGet(K_CACHE,null);
  S.token=token;
  if(prev&&prev.token!==token){lsSet(K_CACHE,null);lsSet(K_PENDING,{});lsSet(K_PENDING_CEL,null);lsSet(K_PENDING_HUMOR,{});}
  S.pending=(prev&&prev.token===token)?lsGet(K_PENDING,{}):{};
  S.pendingHumor=(prev&&prev.token===token)?lsGet(K_PENDING_HUMOR,{}):{};
  if(prev&&prev.token!==token){lsSet(K_PENDING_ESC,{});lsSet(K_ESC_RASCUNHO,{});lsSet(K_HUMOR_PRIV,{});}
  S.pendingEsc=(prev&&prev.token===token)?lsGet(K_PENDING_ESC,{}):{};
  if(prev&&prev.token!==token)lsSet(K_PENDING_EX,[]);
  S.pendingEx=(prev&&prev.token===token)?(lsGet(K_PENDING_EX,[])||[]):[];
  if(prev&&prev.token===token){
    S.name=prev.name;S.config=T.normConfig(prev.config);T.aplicarTema(S.config.tema);S.days=Object.assign({},prev.days,pendingDays());
    S.realidade=Object.assign({},prev.realidade,pendingRealidade());S.humor=comPendentesHumor(normHumores(prev.humor));S.escalas=prev.escalas||{};S.exercicios=prev.exercicios||{};S.offset=prev.offset;S.celebrated=prev.celebrated||{};S.loaded=true;
    document.getElementById("code-screen").hidden=true;document.getElementById("main").hidden=false;render();
  }
  try{
    const ok=await load();
    if(!ok){lsSet(K_TOKEN,null);lsSet(K_CACHE,null);S.loaded=false;showCode("Código não encontrado. Confira o link com sua psicóloga.");return;}
    lsSet(K_TOKEN,token);S.online=true;
    document.getElementById("code-screen").hidden=true;document.getElementById("main").hidden=false;
    render();flush();checkRewards();
  }catch(e){
    S.online=false;
    if(!S.loaded)showCode("Sem conexão com a internet. Tente de novo quando estiver on-line.");
    else renderSync();
  }
}

function refresh(){if(S.token&&S.loaded)load().then(ok=>{if(ok){render();flush();checkRewards();}}).catch(()=>{S.online=false;renderSync();});}
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"){S.viewDate=S.viewDate>T.todayKey()?T.todayKey():S.viewDate;if(S.hmDia>T.todayKey())S.hmDia=T.todayKey();refresh();}});
// anotação do humor: guarda enquanto ela digita (sem redesenhar a tela) e libera o Salvar
// exercícios: guarda o que ela digita sem redesenhar a tela
document.addEventListener("input",e=>{const k=e.target.dataset&&e.target.dataset.exCampo;if(!k)return;exDraft()[k]=e.target.value;});
document.addEventListener("change",e=>{if(e.target.id!=="hm-priv")return;const f=hmAtual();f.priv=!e.target.checked;f.t=(document.getElementById("hm-t")||{}).value||f.t;render();});
document.addEventListener("input",e=>{if(e.target.id!=="hm-t")return;const f=hmAtual();f.t=e.target.value;const b=document.querySelector("[data-hm-salvar]");if(b){const ok=hmIgual({...f,t:f.t.trim()},S.humor[S.hmDia]);b.disabled=!f.n||ok;b.textContent=ok?"Salvo ✓":"Salvar";}});
window.addEventListener("online",()=>{flush();refresh();trySaveCelebrated();});

if("serviceWorker" in navigator){navigator.serviceWorker.register("sw.js").then(r=>{swReg=r;}).catch(()=>{});}
renderInstall();

const fromUrl=(new URLSearchParams(location.search).get("p")||"").replace(/[^a-z0-9]/gi,"").toUpperCase();
const saved=lsGet(K_TOKEN,null);
if(fromUrl)start(fromUrl);else if(saved)start(saved);else showCode("");
})();
