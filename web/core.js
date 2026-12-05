/* Regras de pontuação, datas e efeitos, usados pelo app da paciente e pelo painel. */
(function(){
"use strict";

const CELEB_LABEL={auto:"Variar a cada conquista",confete:"Chuva de confete",baloes:"Balões",fogos:"Fogos de artifício"};
const EMPTY_CONFIG={celebration:"auto",rewards:[],activities:[]};
/* Paletas de cores: a psicóloga escolhe no painel (Cores) e vale para o painel e para o app das pacientes dela
   (vai junto na config de cada paciente). Só mudam fundo, texto, linhas e a cor principal; ouro/coral e
   verde/oliva/terracota (SUDS e Realidade) ficam iguais em todas, porque têm significado. Contraste de
   todos os pares de texto conferido (WCAG AA, 4,5:1). "cafe" é a do site da Beatriz, que já está no CSS. */
const TEMAS={
  cafe:{nome:"Café",cores:{bg:"#FBF7F2",surface:"#FFFFFF",ink:"#624C3D",muted:"#816B5C",line:"#EAD9C8",accent:"#8F6650","accent-soft":"#FAF4F0"}},
  salvia:{nome:"Sálvia",cores:{bg:"#F6F8F3",surface:"#FFFFFF",ink:"#3B4A3A",muted:"#5D6B5B",line:"#DAE4D3",accent:"#56704E","accent-soft":"#EFF4EC"}},
  oceano:{nome:"Oceano",cores:{bg:"#F4F8FA",surface:"#FFFFFF",ink:"#2E4350",muted:"#536C7B",line:"#D5E2EA",accent:"#3A6884","accent-soft":"#ECF3F7"}},
  lavanda:{nome:"Lavanda",cores:{bg:"#F8F6FB",surface:"#FFFFFF",ink:"#433D57",muted:"#67607D",line:"#E2DCEF",accent:"#6A5899","accent-soft":"#F2EFF9"}},
  rosa:{nome:"Rosé",cores:{bg:"#FCF6F6",surface:"#FFFFFF",ink:"#583D44",muted:"#7B5E65",line:"#F0DADE",accent:"#9C5166","accent-soft":"#FAEEF1"}},
  grafite:{nome:"Grafite",cores:{bg:"#F6F6F5",surface:"#FFFFFF",ink:"#33363A",muted:"#5D6166",line:"#DEE0E2",accent:"#4A5663","accent-soft":"#EEF0F2"}},
  cinza:{nome:"Cinza",cores:{bg:"#F6F6F6",surface:"#FFFFFF",ink:"#2E2E2E",muted:"#595959",line:"#D4D4D4",accent:"#5C5C5C","accent-soft":"#F2F2F2"}},
  branco:{nome:"Branco",cores:{bg:"#FFFFFF",surface:"#FFFFFF",ink:"#333333",muted:"#636363",line:"#E2E2E2",accent:"#6E6259","accent-soft":"#F6F4F2"}},
  // fundo claro com detalhes em preto (o app é sempre claro: o fundo preto deixaria as cores do SUDS ilegíveis)
  preto:{nome:"Preto",cores:{bg:"#F7F7F7",surface:"#FFFFFF",ink:"#141414",muted:"#4D4D4D",line:"#D6D6D6",accent:"#141414","accent-soft":"#EDEDED"}},
  amarelo:{nome:"Amarelo",cores:{bg:"#FFFBE8",surface:"#FFFFFF",ink:"#463B10",muted:"#6B5D1F",line:"#EEE1A8",accent:"#7A5F00","accent-soft":"#FFF5CC"}},
  chocolate:{nome:"Chocolate",cores:{bg:"#FAF6F3",surface:"#FFFFFF",ink:"#3E2A20",muted:"#6B5446",line:"#E6D8CE",accent:"#5C3A28","accent-soft":"#F5EDE8"}}
};
const TEMA_KEY="organizer-tema";
const temaValido=id=>Object.prototype.hasOwnProperty.call(TEMAS,id)?id:"cafe";
function aplicarTema(id){
  id=temaValido(id);
  const st=document.documentElement.style,c=TEMAS[id].cores;
  if(document.documentElement.classList.contains("painel")){
    [...Object.keys(c),"shadow","shadow-soft"].forEach(k=>st.removeProperty("--"+k));
    Object.entries(c).forEach(([k,v])=>st.setProperty("--t-"+k,v));
  }else if(id==="cafe")[...Object.keys(c),"shadow","shadow-soft"].forEach(k=>st.removeProperty("--"+k));
  else{
    Object.entries(c).forEach(([k,v])=>st.setProperty("--"+k,v));
    const [r,g,b]=[1,3,5].map(i=>parseInt(c.ink.slice(i,i+2),16));
    st.setProperty("--shadow","0 1px 2px rgba("+r+","+g+","+b+",.08),0 6px 20px rgba("+r+","+g+","+b+",.07)");
    st.setProperty("--shadow-soft","0 1px 2px rgba("+r+","+g+","+b+",.05),0 3px 10px rgba("+r+","+g+","+b+",.05)");
  }
  document.documentElement.dataset.tema=id;
  const m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",c.accent);
  try{localStorage.setItem(TEMA_KEY,id);}catch(_){}
  return id;
}
// a última paleta usada neste aparelho já entra antes de carregar os dados (sem piscar a cor antiga)
try{const t=localStorage.getItem(TEMA_KEY);if(t&&t!=="cafe")aplicarTema(t);}catch(_){}
/* Modelo pré-cadastrado a partir da planilha "Exercício - Escala SUDS": a hierarquia de exposição e os
   reforçadores. Só "Comer uma sobremesa" tinha pontos definidos na planilha; os outros reforçadores são
   sugestões, para a psicóloga ajustar em Configuração. */
const DEFAULT_CONFIG={
  celebration:"auto",
  rewards:[
    {id:"r1",name:"Comer uma sobremesa",points:25},
    {id:"r2",name:"Ficar deitada assistindo série",points:50},
    {id:"r3",name:"Dormir a tarde toda",points:80},
    {id:"r4",name:"Ir no salão fazer uma hidratação",points:120},
    {id:"r5",name:"Comprar roupa para trabalhar",points:200}
  ],
  activities:[
    ["a01","Entrar na sala e cumprimentar",0],["a02","Sair com uma amiga",25],
    ["a03","Atender paciente mulher na UPA",25],["a04","Atender paciente homem na UPA",50],
    ["a05","Atender paciente que está com acompanhante",50],["a06","Ir para o trabalho",75],
    ["a07","Atender paciente que está sem acompanhante",75],["a08","Atender paciente homem no consultório",100],
    ["a09","Atender paciente mulher no consultório",100],["a10","Enfermaria 2 (ala maior)",75],
    ["a11","Enfermaria 3 (menos pessoas)",75],["a12","Semi-intensiva",100],
    ["a13","Enfermaria 1 (ala psiquiátrica)",75],["a14","Academia",25],
    ["a15","Pilates com amiga",25],["a16","Fazer um bolo",25],
    ["a17","Ler artigos",null],["a18","Estudar",null]
  ].map(([id,name,suds])=>({id,name,suds}))
};

/* ---------- datas (fuso local do aparelho) ---------- */
function todayKey(d){d=d||new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
function shiftKey(k,n){const [y,m,d]=k.split("-").map(Number);return todayKey(new Date(y,m-1,d+n));}
function keyDate(k){const [y,m,d]=k.split("-").map(Number);return new Date(y,m-1,d);}
function dayLabel(k){
  const t=todayKey();
  if(k===t)return "Hoje";
  if(k===shiftKey(t,-1))return "Ontem";
  return keyDate(k).toLocaleDateString("pt-BR",{weekday:"long",day:"numeric",month:"short"});
}

/* Escala de Realidade da planilha "Exercício - Escala SUDS": como a exposição foi, de verdade,
   depois de feita — para comparar com o SUDS previsto e ver a ansiedade caindo com a repetição. */
const REALIDADE_SCALE=[
  {v:0,label:"Foi tranquilo",short:"Tranquilo"},
  {v:25,label:"Foi mais tranquilo do que eu imaginava",short:"Mais tranquilo"},
  {v:50,label:"Foi mais ou menos, nem tranquilo nem muito difícil",short:"Mais ou menos"},
  {v:75,label:"Foi difícil, senti bastante desconforto",short:"Difícil"},
  {v:100,label:"Foi tão difícil quanto eu imaginava, ou pior",short:"Muito difícil"}
];
function realidadeShort(v){const f=REALIDADE_SCALE.find(x=>x.v===Number(v));return f?f.short:"";}
function sudsClass(v){const n=Number(v);return n<=25?"l":n<=50?"m":"h";}
/* Para o painel: a sequência de avaliações de Realidade de cada atividade, na ordem em que
   aconteceram, só para quem já tem pelo menos um registro — é o material da "Evolução". */
function realidadeHistory(config,realidade){
  const byAct={};
  Object.keys(realidade||{}).sort().forEach(day=>{
    const rec=(realidade||{})[day]||{};
    Object.keys(rec).forEach(id=>{
      if(rec[id]==null)return;
      (byAct[id]=byAct[id]||[]).push({day,value:rec[id]});
    });
  });
  return config.activities.filter(a=>byAct[a.id]).map(a=>{
    const pts=byAct[a.id],first=pts[0].value,last=pts[pts.length-1].value;
    return {id:a.id,name:a.name,suds:a.suds,sudsHistory:Array.isArray(a.sudsHistory)?a.sudsHistory:[],points:pts,first,last,delta:first-last};
  });
}

/* ---------- comparação por período (painel) ----------
   Semana começa na segunda-feira. "offset" 0 = período atual (pode estar incompleto, é hoje em
   diante), -1 = o anterior completo, e assim por diante. */
function weekStart(k){const d=keyDate(k),dow=(d.getDay()+6)%7;return todayKey(new Date(d.getFullYear(),d.getMonth(),d.getDate()-dow));}
function periodRange(kind,offset){
  const t=todayKey();
  if(kind==="month"){
    const d=keyDate(t),y=d.getFullYear(),m=d.getMonth()+offset;
    return {start:todayKey(new Date(y,m,1)),end:todayKey(new Date(y,m+1,0))};
  }
  const ws=weekStart(shiftKey(t,offset*7));
  return {start:ws,end:shiftKey(ws,6)};
}
function periodStats(config,days,range){
  let points=0,activeDays=0;
  Object.keys(days).forEach(k=>{
    if(k<range.start||k>range.end)return;
    const p=dayPoints(config,days,k);
    if(p>0)activeDays++;
    points+=p;
  });
  return {...range,points,activeDays};
}
function comparePeriods(config,days,kind){
  return {cur:periodStats(config,days,periodRange(kind,0)),prev:periodStats(config,days,periodRange(kind,-1))};
}

/* ---------- pontos ---------- */
// sempre em ordem crescente: reforçadores pelos pontos, atividades pelo SUDS (sem SUDS no fim)
const byPoints=(a,b)=>(Number(a.points)||0)-(Number(b.points)||0);
const sudsKey=a=>a.suds===""||a.suds==null||isNaN(Number(a.suds))?Infinity:Number(a.suds);
const bySuds=(a,b)=>{const x=sudsKey(a),y=sudsKey(b);return x===y?0:x<y?-1:1;};
function normConfig(c){
  c=c||{};
  const cartas=normCartas(c.cartas);
  return {
    celebration:c.celebration||"auto",
    rewards:Array.isArray(c.rewards)?[...c.rewards].sort(byPoints):[],
    activities:Array.isArray(c.activities)?[...c.activities].sort(bySuds):[],
    ...(TEMAS[c.tema]&&Object.prototype.hasOwnProperty.call(TEMAS,c.tema)?{tema:c.tema}:{}),
    ...(c.trilha===true||c.trilha===false?{trilha:c.trilha}:{}),
    ...(c.humor===true?{humor:true}:{}),
    ...(c.mascote===true?{mascote:true}:{}),
    ...(cartas?{cartas}:{}),
    ...(normEscalas(c.escalas).length?{escalas:normEscalas(c.escalas)}:{}),
    ...(normExercicios(c.exercicios).length?{exercicios:normExercicios(c.exercicios)}:{}),
    ...(normMateriais(c.materiais).length?{materiais:normMateriais(c.materiais)}:{}),
    ...(normModeloApp(c.modelo)?{modelo:normModeloApp(c.modelo)}:{}),
    ...(normAnamneseModelo(c.anamnese)?{anamnese:normAnamneseModelo(c.anamnese)}:{})
  };
}
/* Atividades e Reforçadores aparecem no app dela? Vale o que a psicóloga escolheu. Sem escolha: sim, a não ser que ela tenha
   liberado as cartas e a paciente nunca tenha marcado nada (o recurso em uso é o das cartas). */
function temTrilha(config,days){
  if(config.trilha===true||config.trilha===false)return config.trilha;
  return !config.cartas||Object.values(days||{}).some(a=>a&&a.length);
}
/* Cartas que a psicóloga liberou no app (recurso Cartas de intimidade): cópia das fases escolhidas, já com o texto
   que ela editou. Só texto, com limite de tamanho; sem nenhuma fase com carta = sem cartas. */
function normCartas(c){
  if(!c||typeof c!=="object"||!Array.isArray(c.fases))return null;
  const t=(x,n)=>String(x==null?"":x).trim().slice(0,n);
  const fases=c.fases.slice(0,8).map(f=>({id:t(f&&f.id,20),nome:t(f&&f.nome,60),quem:t(f&&f.quem,40),sobre:t(f&&f.sobre,400),
    cartas:(Array.isArray(f&&f.cartas)?f.cartas:[]).slice(0,80).map(k=>({id:t(k&&k.id,40),titulo:t(k&&k.titulo,120),texto:t(k&&k.texto,1200),dica:t(k&&k.dica,400)}))
      .filter(k=>k.id&&(k.titulo||k.texto))})).filter(f=>f.id&&f.cartas.length);
  if(!fases.length)return null;
  return {nome:t(c.nome,60)||"Cartas",regras:(Array.isArray(c.regras)?c.regras:[]).slice(0,12).map(r=>t(r,400)).filter(Boolean),fases,em:t(c.em,10)};
}
function dayPoints(config,days,k){
  const ids=new Set(config.activities.map(a=>a.id));
  return (days[k]||[]).filter(id=>ids.has(id)).length;
}
function rawPoints(config,days){let t=0;for(const k in days)t+=dayPoints(config,days,k);return t;}
function totalPoints(config,days,offset){return Math.max(0,rawPoints(config,days)+(Number(offset)||0));}
/* Aviso "quase lá": faltando 5 pontos (reforçador < 100) ou 10 (>= 100). */
function nearWindow(p){return p>=100?10:5;}
function sortedRewards(config){return config.rewards.filter(r=>r.points>0).sort((a,b)=>a.points-b.points);}
/* Reforçador é reusável: a cada "points" pontos ela ganha de novo (tipo ficha trocada por prêmio),
   não um troféu de uma vez só. "times" = quantas vezes já ganhou; "left" = quantos pontos faltam
   para a PRÓXIMA vez (nunca 0 — assim que uma vez fecha, a próxima já precisa de um ciclo inteiro). */
function rewardCycle(r,total){
  const times=r.points>0?Math.floor(total/r.points):0;
  const rem=r.points>0?total%r.points:0;
  const left=rem===0?r.points:r.points-rem;
  return {times,left,pct:r.points>0?(rem/r.points)*100:0};
}
/* Ainda usado só pela trilha de bolinhas do placar (visão geral): se ela já ganhou aquele
   reforçador ALGUMA vez. Não precisa saber quantas vezes — é só um marco no caminho. */
function rewardStatus(r,total){
  const left=r.points-total;
  if(left<=0)return {kind:"won",left:0};
  if(left<=nearWindow(r.points))return {kind:"near",left};
  return {kind:"far",left};
}
/* O reforçador cuja PRÓXIMA vez está mais perto agora (olhando todos, não só o mais barato). */
function nextUp(config,total){
  let best=null;
  sortedRewards(config).forEach(r=>{
    const c=rewardCycle(r,total);
    if(!best||c.left<best.left)best={r,...c};
  });
  return best;
}
/* Igual, mas só devolve algo quando está "quase lá" (dentro da janela de aviso). */
function nearest(config,total){
  const n=nextUp(config,total);
  if(!n||n.left>nearWindow(n.r.points))return null;
  return {r:n.r,s:{kind:"near",left:n.left}};
}
function pickStyle(config,r){
  const c=config.celebration||"auto";
  if(c!=="auto")return c;
  const i=sortedRewards(config).findIndex(x=>x.id===r.id);
  return ["confete","baloes","fogos"][Math.max(0,i)%3];
}

/* ---------- renderização compartilhada ---------- */
const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function sudsChip(v){
  if(v==null||v==="")return "";
  const n=Number(v);
  return '<span class="suds '+sudsClass(n)+'" title="Ansiedade prevista (SUDS)">SUDS '+n+'</span>';
}
function scoreHTML(config,days,offset){
  const total=totalPoints(config,days,offset),rw=sortedRewards(config);
  const max=Math.max(rw.length?rw[rw.length-1].points:1,total,1);
  const tp=dayPoints(config,days,todayKey());
  let stops="",lastX=-99;
  rw.forEach(r=>{
    const st=rewardStatus(r,total),pct=r.points/max*100;
    stops+='<span class="stop '+(st.kind==="won"?"won":st.kind==="near"?"near":"")+'" style="left:'+pct+'%" title="'+esc(r.name)+'"></span>';
    if(pct-lastX>9){stops+='<span class="stop-label" style="left:'+pct+'%">'+r.points+'</span>';lastX=pct;}
  });
  const next=nextUp(config,total);
  return '<div class="score-top"><div><div class="eyebrow">Pontos acumulados</div><div class="total">'+total+'<small>pts</small></div></div>'+
    '<span class="today-pill">+'+tp+' hoje</span></div>'+
    '<div class="track" aria-hidden="true"><div class="track-line"></div><div class="track-fill" style="width:'+Math.min(100,total/max*100)+'%"></div>'+stops+'</div>'+
    '<div class="next">'+(next?'<span class="muted">Próximo reforçador:</span> <b>'+esc(next.r.name)+'</b> <span class="muted">· faltam '+next.left+'</span>':
      '<span class="muted">Nenhum reforçador cadastrado ainda.</span>')+'</div>';
}
function nudgeHTML(config,total){
  const n=nearest(config,total);
  if(!n)return "";
  return '<div class="nudge" role="status"><div class="nudge-num">'+n.s.left+'</div><p><b>Falta pouco para você conseguir: '+esc(n.r.name)+'.</b><br>Só mais um pouco! '+
    (n.s.left===1?"Falta 1 ponto.":"Faltam "+n.s.left+" pontos.")+'</p></div>';
}
function rewardsHTML(config,total){
  const rw=sortedRewards(config);
  if(!rw.length)return '<p class="muted">Nenhum reforçador cadastrado ainda.</p>';
  return '<div class="list">'+rw.map(r=>{
    const c=rewardCycle(r,total);
    const wonBefore=c.times>0;
    const nearChip=c.left<=nearWindow(r.points)?'<span class="chip near">Quase lá · faltam '+c.left+'</span>':'<span class="chip far">Faltam '+c.left+(wonBefore?' pra próxima':'')+'</span>';
    const timesChip=wonBefore?'<span class="chip won">Já ganhou '+c.times+(c.times===1?' vez':' vezes')+'</span>':'';
    return '<div class="rw '+(wonBefore?"won":c.left<=nearWindow(r.points)?"near":"far")+'"><div class="rw-head"><span class="rw-name">'+esc(r.name)+'</span><span class="rw-pts">'+r.points+' pts</span></div>'+
      '<div class="bar"><i style="width:'+c.pct+'%"></i></div><div class="rw-chips">'+timesChip+nearChip+'</div></div>';
  }).join("")+'</div>';
}
function weekHTML(config,days,n){
  const t=todayKey(),vals=[];
  for(let i=n-1;i>=0;i--){const k=shiftKey(t,-i);vals.push([k,dayPoints(config,days,k)]);}
  const vmax=Math.max(1,...vals.map(v=>v[1]));
  return '<div class="week">'+vals.map(([k,v])=>{
    const wd=n>7?String(keyDate(k).getDate()):keyDate(k).toLocaleDateString("pt-BR",{weekday:"narrow"}).toUpperCase();
    return '<div class="wk" title="'+esc(dayLabel(k))+': '+v+' pontos"><span>'+v+'</span><div class="wk-bar'+(v?"":" zero")+'" style="height:'+(v?Math.max(8,v/vmax*44):3)+'px"></div><span>'+wd+'</span></div>';
  }).join("")+'</div>';
}

/* ---------- Diário do humor ----------
   Um registro por dia: n = 1 (muito mal) a 5 (muito bem), e = emoções escolhidas, t = o que aconteceu (opcional). */
const HUMOR=[[1,"Muito mal"],[2,"Mal"],[3,"Mais ou menos"],[4,"Bem"],[5,"Muito bem"]];
const EMOCOES=["Alegria","Calma","Gratidão","Esperança","Ansiedade","Tristeza","Raiva","Medo","Culpa","Vergonha","Cansaço","Solidão"];
function normHumor(h){
  if(!h||typeof h!=="object")return null;
  const n=Math.round(Number(h.n));if(!(n>=1&&n<=5))return null;
  const e=[...new Set((Array.isArray(h.e)?h.e:[]).map(x=>String(x).trim().slice(0,30)).filter(Boolean))].slice(0,10);
  // p = ela escreveu algo e escolheu guardar só no celular dela (o texto não vem para cá)
  return {n,e,t:String(h.t==null?"":h.t).slice(0,600),...(h.p===true?{p:true}:{})};
}
const humorLabel=n=>(HUMOR.find(x=>x[0]===n)||[0,""])[1];
// cor pela leitura calmo -> severo do app: 1-2 terracota, 3 oliva, 4-5 verde
const humorClass=n=>n>=4?"l":n===3?"m":"h";
// carinha desenhada (não emoji: fica igual em todo aparelho); "extra" entra na tag svg (x, y... dentro de outro svg)
function humorFace(n,size,extra){
  const c=[-7,-3.5,0,3.5,7][n-1]||0,sz=size||28;
  return '<svg class="hm-face '+humorClass(n)+'" viewBox="0 0 32 32" width="'+sz+'" height="'+sz+'" aria-hidden="true"'+(extra||"")+'>'+
    '<circle cx="16" cy="16" r="14.5" fill="currentColor" fill-opacity=".14" stroke="currentColor" stroke-width="1.6"/>'+
    '<circle cx="11" cy="13" r="1.9" fill="currentColor"/><circle cx="21" cy="13" r="1.9" fill="currentColor"/>'+
    '<path d="M9.5 '+(21-c/2)+' Q16 '+(21+c)+' 22.5 '+(21-c/2)+'" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
}

/* ---------- Escalas (recurso Escalas): a psicóloga pede no app, a paciente responde, a pontuação sai daqui ----------
   config.escalas = [{id, desde}]: "desde" é o dia do pedido; uma resposta desse dia em diante vale como respondida.
   DASS-21: Lovibond & Lovibond (1995), domínio público; versão brasileira de Vignola & Tucci (2014). Cada subescala soma 7
   itens (0 a 3) e é multiplicada por 2 para usar os pontos de corte da DASS-42 (Lovibond & Lovibond, 2004). */
const ESCALAS={
  dass21:{id:"dass21",nome:"DASS-21",titulo:"Escala de Depressão, Ansiedade e Estresse (DASS-21)",periodo:"durante a última semana",
    instrucao:"Leia cada frase e marque o quanto ela se aplicou a você durante a última semana. Não há respostas certas ou erradas.",
    opcoes:[[0,"Não se aplicou de maneira alguma"],[1,"Aplicou-se em algum grau, ou por pouco tempo"],[2,"Aplicou-se em algum grau considerável, ou por uma boa parte do tempo"],[3,"Aplicou-se muito, ou na maioria do tempo"]],
    itens:["Achei difícil me acalmar","Senti minha boca seca","Não consegui vivenciar nenhum sentimento positivo",
      "Tive dificuldade em respirar em alguns momentos (ex. respiração ofegante, falta de ar, sem ter feito esforço físico)",
      "Achei difícil ter iniciativa para fazer as coisas","Tive a tendência de reagir de forma exagerada às situações","Senti tremores (ex. nas mãos)",
      "Senti que estava sempre nervoso(a)","Preocupei-me com situações em que eu pudesse entrar em pânico e parecesse ridículo(a)",
      "Senti que não tinha nada a desejar","Senti-me agitado(a)","Achei difícil relaxar","Senti-me depressivo(a) e sem ânimo",
      "Fui intolerante com as coisas que me impediam de continuar o que eu estava fazendo","Senti que ia entrar em pânico",
      "Não consegui me entusiasmar com nada","Senti que não tinha valor como pessoa","Senti que estava um pouco emotivo(a)/sensível demais",
      "Sabia que meu coração estava alterado mesmo não tendo feito nenhum esforço físico (ex. aumento da frequência cardíaca, disritmia cardíaca)",
      "Senti medo sem ter motivo","Senti que a vida não tinha sentido"],
    // [chave, nome, itens (1 a 21), limite de cada faixa até "Severo"] — acima do último, "Extremamente severo"
    sub:[["d","Depressão",[3,5,10,13,16,17,21],[9,13,20,27]],["a","Ansiedade",[2,4,7,9,15,19,20],[7,9,14,19]],["e","Estresse",[1,6,8,11,12,14,18],[14,18,25,33]]],
    mult:2,max:42,faixas:["Normal","Leve","Moderado","Severo","Extremamente severo"],
    fonte:"Lovibond & Lovibond (1995). Versão brasileira: Vignola & Tucci (2014). Pontos de corte: Lovibond & Lovibond (2004)."},
  // PHQ-9 e GAD-7: domínio público (Pfizer). Pontos de corte dos artigos originais.
  phq9:{id:"phq9",nome:"PHQ-9",titulo:"Questionário sobre a Saúde do Paciente (PHQ-9)",periodo:"nas últimas 2 semanas",
    instrucao:"Nas últimas 2 semanas, com que frequência você foi incomodado(a) por cada um destes problemas?",
    opcoes:[[0,"Nenhuma vez"],[1,"Vários dias"],[2,"Mais da metade dos dias"],[3,"Quase todos os dias"]],
    itens:["Pouco interesse ou pouco prazer em fazer as coisas","Se sentir “para baixo”, deprimido(a) ou sem perspectiva",
      "Dificuldade para pegar no sono ou permanecer dormindo, ou dormir mais do que o de costume","Se sentir cansado(a) ou com pouca energia",
      "Falta de apetite ou comendo demais","Se sentir mal consigo mesmo(a), ou achar que você é um fracasso ou que decepcionou sua família ou você mesmo(a)",
      "Dificuldade para se concentrar nas coisas, como ler o jornal ou ver televisão",
      "Lentidão para se movimentar ou falar, a ponto de outras pessoas perceberem; ou o oposto: estar tão agitado(a) ou irrequieto(a) que você fica andando de um lado para o outro muito mais do que de costume",
      "Pensar em se ferir de alguma maneira ou que seria melhor estar morto(a)"],
    sub:[["t","Total",[1,2,3,4,5,6,7,8,9],[4,9,14,19]]],mult:1,max:27,faixas:["Mínimo","Leve","Moderado","Moderadamente grave","Grave"],
    // pergunta 9 acima de zero: aviso em destaque para a psicóloga, e o app mostra onde pedir ajuda
    alerta:{item:9,texto:"Ela respondeu acima de zero na pergunta 9 (pensar em se ferir ou que seria melhor estar morto(a)). Avalie o risco com ela."},
    apoio:true,
    fonte:"Kroenke, Spitzer & Williams (2001). Versão brasileira validada por Santos et al. (2013). Domínio público."},
  gad7:{id:"gad7",nome:"GAD-7",titulo:"Escala de Ansiedade Generalizada (GAD-7)",periodo:"nas últimas 2 semanas",
    instrucao:"Nas últimas 2 semanas, com que frequência você foi incomodado(a) por cada um destes problemas?",
    opcoes:[[0,"Nenhuma vez"],[1,"Vários dias"],[2,"Mais da metade dos dias"],[3,"Quase todos os dias"]],
    itens:["Sentir-se nervoso(a), ansioso(a) ou muito tenso(a)","Não ser capaz de impedir ou de controlar as preocupações","Preocupar-se muito com diversas coisas",
      "Dificuldade para relaxar","Ficar tão agitado(a) que se torna difícil permanecer sentado(a)","Ficar facilmente aborrecido(a) ou irritado(a)",
      "Sentir medo como se algo horrível fosse acontecer"],
    sub:[["t","Total",[1,2,3,4,5,6,7],[4,9,14]]],mult:1,max:21,faixas:["Mínimo","Leve","Moderado","Grave"],
    fonte:"Spitzer, Kroenke, Williams & Löwe (2006). Propriedades no Brasil: Silva et al. (2023). Domínio público."},
  sast:{id:"sast",nome:"SAST",titulo:"Escala de Rastreamento para Dependência de Sexo (SAST)",periodo:"nos últimos 12 meses",
    instrucao:"Responda sim ou não, pensando nos últimos 12 meses. Não há respostas certas ou erradas: responda com sinceridade.",
    opcoes:[[0,"Não"],[1,"Sim"]],
    itens:["Você sofreu abuso sexual quando criança ou na adolescência?","Você tem assinado ou comprado regularmente revistas pornográficas?",
      "Seus pais tiveram problemas de ordem sexual?","Você frequentemente se percebe preocupado(a) com questões sexuais?","Você acha que seu comportamento sexual não é normal?",
      "Seu(sua) esposo(a) ou companheiro(a) se preocupa ou até mesmo reclama de seu comportamento sexual?",
      "Para você é difícil interromper seu comportamento sexual mesmo sabendo que é inadequado?","Você chega a se sentir mal por causa de sua conduta sexual?",
      "Sua conduta sexual já causou problemas a você ou à sua família?","Você alguma vez buscou ajuda para lidar com comportamentos sexuais de que não gostava?",
      "Você já chegou a se preocupar com o fato das pessoas descobrirem a respeito de suas atividades sexuais?","Alguém já se feriu emocionalmente devido à sua conduta sexual?",
      "Alguma de suas atividades sexuais é ilegal?","Você já prometeu deixar de fazer alguma coisa relacionada ao seu comportamento sexual?",
      "Você já fez alguma tentativa de interromper algum aspecto de sua conduta sexual e acabou não conseguindo?","Você tem que esconder dos outros algum aspecto de seu comportamento sexual?",
      "Você já tentou parar de fazer alguma coisa relacionada a sua atividade sexual?","Você já achou que o seu comportamento sexual era degradante?",
      "Para você, sexo é uma forma de escapar de seus problemas?","Você se sente deprimido(a) após fazer sexo?","Você já sentiu necessidade de deixar de praticar alguma forma de comportamento sexual?",
      "Sua atividade sexual interfere em sua vida familiar?","Você já manteve práticas sexuais com menores de idade?","Você sente que é controlado(a) por seu desejo sexual?",
      "Você sente que seu desejo sexual é mais forte do que você?"],
    sub:[["t","Total",Array.from({length:25},(_,i)=>i+1),[5]]],mult:1,max:25,faixas:["Abaixo do ponto de corte","Rastreamento positivo"],
    fonte:"Carnes (1989). Versão brasileira: Silveira, Vieira, Palomo & Silveira (2000), ponto de corte 6."}
};
// pergunta de risco respondida acima de zero (só nas escalas que têm uma)
const alertaEscala=(id,r)=>{const E=ESCALAS[id];return !!(E&&E.alerta&&Array.isArray(r)&&Number(r[E.alerta.item-1])>0);};
const temEscala=id=>Object.prototype.hasOwnProperty.call(ESCALAS,id);
function normEscalas(x){
  const vistos=new Set();
  return (Array.isArray(x)?x:[]).filter(e=>e&&temEscala(e.id)&&/^\d{4}-\d{2}-\d{2}$/.test(e.desde||"")&&!vistos.has(e.id)&&vistos.add(e.id)).map(e=>({id:e.id,desde:e.desde,...(ESCALA_CADA.some(c=>c[0]&&c[0]===Number(e.cada))?{cada:Number(e.cada)}:{})}));
}
/* Repetir sozinha: "cada" = dias depois da última resposta (no app ou na sessão) em que ela volta a aparecer no app. */
const ESCALA_CADA=[[0,"Só uma vez"],[7,"Toda semana"],[14,"A cada 2 semanas"],[21,"A cada 3 semanas"],[28,"A cada 4 semanas"]];
const escalaCadaTxt=n=>((ESCALA_CADA.find(c=>c[0]===n)||[0,""])[1]).toLowerCase();
/* Dia (aaaa-mm-dd) em que a escala pedida aparece (de novo) no app; null = já respondida e sem repetição. */
function escalaProxima(e,ult){
  if(!e)return null;
  if(!ult||ult<e.desde)return e.desde;
  return e.cada?shiftKey(ult,e.cada):null;
}
/* Está no app agora? Pedido ainda não respondido: sim (como sempre foi); respondido e com repetição: quando chega o dia. */
function escalaPendente(e,ult,hoje){
  if(!e)return false;
  if(!ult||ult<e.desde)return true;
  return !!e.cada&&shiftKey(ult,e.cada)<=(hoje||todayKey());
}
// respostas completas (uma por item, de 0 a 3)? devolve as respostas limpas ou null
function respostasValidas(id,r){
  const E=ESCALAS[id];if(!E||!Array.isArray(r)||r.length!==E.itens.length)return null;
  const v=r.map(Number);return v.every(n=>Number.isInteger(n)&&n>=0&&n<=E.opcoes.length-1)?v:null;
}
// pontuação por subescala: bruto (soma), escore (bruto × mult) e a faixa (0 = Normal … 4 = Extremamente severo)
function pontuarEscala(id,r){
  const E=ESCALAS[id],v=respostasValidas(id,r);if(!v)return null;
  return E.sub.map(([k,nome,itens,cortes])=>{
    const bruto=itens.reduce((s,i)=>s+v[i-1],0),escore=bruto*E.mult,nivel=cortes.findIndex(c=>escore<=c);
    const n=nivel<0?cortes.length:nivel;
    return {k,nome,bruto,escore,nivel:n,faixa:E.faixas[n]};
  });
}


/* ---------- Exercícios e materiais (recurso do painel; aba Exercícios no app) ----------
   Conteúdo próprio do Organizer, escrito a partir de técnicas clássicas da TCC. A psicóloga libera cada um para cada paciente
   (config.exercicios = [{id, desde}]). "campos" = o que a paciente registra no app (cada registro volta para o painel);
   sem campos = só leitura. Tipos de campo: texto (curto), longo, nota10 (0 a 10), nota100 (0 a 100, de 10 em 10), sim (sim/não). */
const EXERCICIOS={
  rpd:{id:"rpd",nome:"Registro de pensamentos",resumo:"Para quando a emoção apertar: anotar a situação, o pensamento e olhar para ele de outro jeito.",
    texto:["Nem sempre é a situação que nos faz sentir de um jeito: é o que pensamos sobre ela. Anotar ajuda a enxergar o pensamento e a conferir se ele é tão verdadeiro quanto parece.",
      "Preencha quando perceber uma mudança forte no que está sentindo, de preferência no mesmo dia."],
    campos:[{k:"situacao",rot:"O que aconteceu? (onde, com quem, quando)",tipo:"longo"},{k:"emocao",rot:"O que você sentiu?",tipo:"texto"},
      {k:"intensidade",rot:"Quão forte foi a emoção? (0 a 100)",tipo:"nota100"},{k:"pensamento",rot:"O que passou pela sua cabeça?",tipo:"longo"},
      {k:"favor",rot:"O que mostra que esse pensamento é verdade?",tipo:"longo"},{k:"contra",rot:"O que mostra que ele pode não ser bem assim?",tipo:"longo"},
      {k:"alternativo",rot:"Um jeito mais equilibrado de pensar sobre isso",tipo:"longo"},{k:"depois",rot:"E agora, quão forte está a emoção? (0 a 100)",tipo:"nota100"}]},
  respiracao:{id:"respiracao",nome:"Respiração diafragmática",resumo:"Uma respiração lenta, pela barriga, para baixar a ativação do corpo.",
    texto:["Sente-se ou deite-se de um jeito confortável. Coloque uma mão no peito e a outra na barriga.",
      "Inspire pelo nariz contando até 4, deixando a barriga subir (a mão do peito quase não se mexe). Segure por 1 ou 2 segundos.",
      "Solte o ar devagar pela boca, contando até 6. Repita por 5 minutos.",
      "Funciona melhor quando é treinada todos os dias, também nos momentos tranquilos, e não só na hora da crise."],
    campos:[{k:"antes",rot:"Ansiedade antes (0 a 10)",tipo:"nota10"},{k:"depois",rot:"Ansiedade depois (0 a 10)",tipo:"nota10"},{k:"obs",rot:"Como foi? (opcional)",tipo:"texto"}]},
  prazer:{id:"prazer",nome:"Atividades que fazem bem",resumo:"Escolher pequenas atividades agradáveis ou importantes e registrar como foi.",
    texto:["Quando o humor cai, a gente tende a fazer menos coisas, e fazer menos derruba ainda mais o humor. Dá para inverter esse ciclo começando pequeno.",
      "Ideias: caminhar 10 minutos, ouvir uma música de que gosta, ligar para alguém, tomar um café com calma, cozinhar algo simples, arrumar um cantinho da casa, ver o pôr do sol, ler algumas páginas.",
      "Não espere ter vontade: a vontade costuma vir depois de começar."],
    campos:[{k:"atividade",rot:"O que você fez?",tipo:"texto"},{k:"prazer",rot:"Quanto prazer trouxe? (0 a 10)",tipo:"nota10"},{k:"sentido",rot:"Quanto sentido ou sensação de dever cumprido? (0 a 10)",tipo:"nota10"}]},
  enfrentamento:{id:"enfrentamento",nome:"Cartão de enfrentamento",resumo:"Um lembrete pronto para as situações difíceis: o que dizer a si mesma(o) e o que fazer.",
    texto:["Monte o cartão com calma, de preferência junto com a sua psicóloga, e deixe à mão (pode tirar print). Na hora difícil, é só ler."],
    campos:[{k:"situacao",rot:"Quando usar este cartão",tipo:"texto"},{k:"lembrar",rot:"O que é importante me lembrar",tipo:"longo"},{k:"fazer",rot:"O que eu posso fazer",tipo:"longo"}]},
  preocupacao:{id:"preocupacao",nome:"Horário da preocupação",resumo:"Adiar as preocupações para um horário combinado, em vez de ruminar o dia inteiro.",
    texto:["Escolha um horário fixo do dia, de 15 a 20 minutos, para pensar nas preocupações (de preferência longe da hora de dormir).",
      "Quando uma preocupação aparecer fora desse horário, anote aqui em poucas palavras e volte para o que estava fazendo.",
      "No horário combinado, leia o que anotou: o que dá para resolver vira um próximo passo; o que não depende de você, você pode deixar ir."],
    campos:[{k:"preocupacao",rot:"A preocupação",tipo:"texto"},{k:"resolver",rot:"Dá para fazer algo sobre isso?",tipo:"sim"},{k:"passo",rot:"Se sim, qual o próximo passo?",tipo:"texto"}]},
  sono:{id:"sono",nome:"Cuidados com o sono",resumo:"Hábitos que ajudam a dormir melhor (só leitura).",
    texto:["Tente deitar e levantar no mesmo horário todos os dias, inclusive no fim de semana.",
      "Use a cama para dormir: evite trabalhar, comer ou ficar no celular deitada(o). Diminua as telas e a luz forte na última hora antes de deitar.",
      "Evite café, chá preto, refrigerante de cola e energéticos depois do meio da tarde, e álcool perto da hora de dormir.",
      "Se não pegar no sono em uns 20 minutos, levante, faça algo calmo com pouca luz e volte quando sentir sono.",
      "Movimentar o corpo durante o dia ajuda, mas evite exercício intenso perto de deitar."],
    campos:[]}
};
const temExercicio=id=>Object.prototype.hasOwnProperty.call(EXERCICIOS,id);
function normExercicios(x){
  const vistos=new Set();
  return (Array.isArray(x)?x:[]).filter(e=>e&&temExercicio(e.id)&&/^\d{4}-\d{2}-\d{2}$/.test(e.desde||"")&&!vistos.has(e.id)&&vistos.add(e.id)).map(e=>({id:e.id,desde:e.desde}));
}
// registro limpo de um exercício (só os campos dele, no formato certo); null se vazio
function normRegistro(id,d){
  const E=EXERCICIOS[id];if(!E||!d||typeof d!=="object")return null;const out={};
  E.campos.forEach(c=>{
    const v=d[c.k];if(v==null||v==="")return;
    if(c.tipo==="nota10"||c.tipo==="nota100"){const n=Number(v),max=c.tipo==="nota10"?10:100;if(Number.isFinite(n)&&n>=0&&n<=max)out[c.k]=Math.round(n);}
    else if(c.tipo==="sim"){if(v===true||v===false)out[c.k]=v;}
    else{const t=String(v).trim().slice(0,c.tipo==="longo"?1500:300);if(t)out[c.k]=t;}
  });
  return Object.keys(out).length?out:null;
}
const valorCampo=(c,v)=>v==null?"":c.tipo==="sim"?(v?"Sim":"Não"):String(v);

/* ---------- qual paciente um texto cita ----------
   Título de compromisso do Google, linha de planilha... Vale o nome completo; ou o primeiro nome com outro pedaço do nome;
   ou só o primeiro nome, se nenhuma outra paciente da lista tiver o mesmo. Sem acento e sem maiúsculas. */
const normNome=t=>String(t||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
function casaNome(texto,lista){
  const t=" "+normNome(texto)+" ",tem=w=>!!w&&t.includes(" "+w+" ");
  const ps=(lista||[]).map(p=>{const ws=normNome(p.name).split(" ").filter(Boolean);return {id:p.id,ws,full:ws.join(" ")};}).filter(x=>x.ws.length);
  const inteiro=ps.filter(x=>tem(x.full)).sort((a,b)=>b.full.length-a.full.length);if(inteiro.length)return inteiro[0].id;
  const dois=ps.filter(x=>tem(x.ws[0])&&x.ws.slice(1).some(w=>w.length>=3&&tem(w)));if(dois.length===1)return dois[0].id;
  const prim=ps.filter(x=>x.ws[0].length>=3&&tem(x.ws[0])),mesmo=ps.filter(x=>prim.some(y=>y.ws[0]===x.ws[0]));
  return prim.length===1&&mesmo.length===1?prim[0].id:null;
}

/* Materiais da Biblioteca liberados no app (config.materiais): só id, título e tipo. O arquivo continua privado; o app pede
   um link temporário à função material-paciente, que confere o código do link. */
const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function normMateriais(x){
  const vistos=new Set(),t=(v,n)=>String(v==null?"":v).trim().slice(0,n);
  return (Array.isArray(x)?x:[]).filter(m=>m&&UUID_RE.test(m.id||"")&&!vistos.has(m.id)&&vistos.add(m.id)).slice(0,60)
    .map(m=>({id:String(m.id).toLowerCase(),titulo:t(m.titulo,120)||"Material",tipo:m.tipo==="img"?"img":"pdf",...(/^\d{4}-\d{2}-\d{2}$/.test(m.desde||"")?{desde:m.desde}:{})}));
}
/* Modelo cognitivo enviado ao app (config.modelo): cópia dos exemplos escolhidos, só texto. */
const MODELO_CAMPOS=[["situacao","Situação"],["pensamento","Pensamento automático"],["emocao","Emoção"],["comportamento","Comportamento e reação do corpo"]];
function normModeloApp(x){
  const t=(v,n)=>String(v==null?"":v).trim().slice(0,n),vistos=new Set();
  const itens=(x&&Array.isArray(x.itens)?x.itens:[]).filter(i=>i&&t(i.id,40)&&!vistos.has(t(i.id,40))&&vistos.add(t(i.id,40))).slice(0,12).map(i=>{
    const o={id:t(i.id,40),titulo:t(i.titulo,80),data:/^\d{4}-\d{2}-\d{2}$/.test(i.data||"")?i.data:""};
    MODELO_CAMPOS.forEach(([k])=>{o[k]=t(i[k],600);});return o;
  }).filter(i=>MODELO_CAMPOS.some(([k])=>i[k]));
  return itens.length?{itens}:null;
}

/* ---------- Mascote (a psicóloga libera no painel: config.mascote) ----------
   Um bichinho-semente original que cresce com os dias em que a paciente usa o app (marca atividade, registra o humor,
   faz um exercício, responde um questionário). Nunca pune: sem vir por uns dias, ele só tira um cochilo; nada se perde. */
const MASCOTE_CORES={
  menta:{nome:"Menta",corpo:"#8FD3B6",borda:"#5BAE8D"},
  pessego:{nome:"Pêssego",corpo:"#F6B38E",borda:"#D9875F"},
  ceu:{nome:"Céu",corpo:"#9CC7F0",borda:"#6A9FD3"},
  lilas:{nome:"Lilás",corpo:"#C7B0EE",borda:"#9A80CF"},
  sol:{nome:"Sol",corpo:"#F5D27A",borda:"#CFA647"}
};
// [dias com registro a partir dos quais chega nessa fase, nome da fase]
const MASCOTE_FASES=[[0,"Semente"],[1,"Brotinho"],[3,"Broto"],[7,"Mudinha"],[14,"Botão"],[30,"Florzinha"]];
const MASCOTE_FRASES={
  feliz:["Hoje já teve registro. Fiquei feliz!","Cada dia que você vem, eu cresço um pouquinho.","Passo pequeno também conta.","Estou torcendo por você."],
  tranquilo:["Que bom te ver por aqui!","Hoje é um bom dia para uma coisinha só.","Respira fundo comigo? Inspira... e solta devagar.","Estou torcendo por você."],
  cochilando:["Zzz... ah, oi! Eu só estava tirando um cochilo. Que bom te ver.","Acordei! Quando quiser, fazemos uma coisinha juntos.","Sem pressa. Estou aqui quando você precisar."]
};
/* Dias (aaaa-mm-dd) em que ela usou o app: atividades marcadas, humor, exercícios e questionários. */
function mascoteDias(st){
  const s=new Set(),dia=/^\d{4}-\d{2}-\d{2}$/;
  for(const k in (st.days||{}))if(dia.test(k)&&(st.days[k]||[]).length)s.add(k);
  for(const k in (st.humor||{}))if(dia.test(k)&&st.humor[k])s.add(k);
  for(const k in (st.escalas||{})){const d=st.escalas[k];if(typeof d==="string"&&dia.test(d))s.add(d);}
  for(const k in (st.exercicios||{}))(Array.isArray(st.exercicios[k])?st.exercicios[k]:[]).forEach(r=>{
    const t=r&&Date.parse(r.em);if(!t)return;const d=new Date(t);
    s.add(d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"));});
  return s;
}
/* Fase (pelo total de dias com registro), humor (pelo último dia) e quanto falta para a próxima fase. */
function mascoteEstado(dias,hoje){
  hoje=hoje||todayKey();
  const lista=[...dias].filter(d=>d<=hoje).sort(),n=lista.length,ult=lista[n-1]||null;
  let fase=0;MASCOTE_FASES.forEach((f,i)=>{if(n>=f[0])fase=i;});
  const prox=MASCOTE_FASES[fase+1]||null;
  const humor=ult===hoje?"feliz":ult&&ult>=shiftKey(hoje,-2)?"tranquilo":"cochilando";
  return {dias:n,fase,faseNome:MASCOTE_FASES[fase][1],humor,falta:prox?prox[0]-n:0,proxNome:prox?prox[1]:null};
}
const mascoteCor=c=>Object.prototype.hasOwnProperty.call(MASCOTE_CORES,c)?c:"menta";
function mascoteFolha(x,y,ang,len){
  const a=len*.3,b=len*.75;
  return '<path class="msc-folha" transform="translate('+x+' '+y+') rotate('+ang+')" d="M0 0C'+a+' '+(-len*.42)+' '+b+' '+(-len*.38)+' '+len+' 0C'+b+' '+(len*.38)+' '+a+' '+(len*.42)+' 0 0Z"/>';
}
/* O desenho: corpo redondo com rostinho; o broto da cabeça muda com a fase (semente → flor). */
function mascoteSVG(fase,humor,cor,size,rotulo){
  const c=MASCOTE_CORES[mascoteCor(cor)],f=Math.max(0,Math.min(5,fase|0)),esc_=s=>esc(s);
  const topo=[52,46,42,36,32,32][f],sc=(.78+.044*f).toFixed(3);
  let broto='';
  if(f===0)broto='<path class="msc-caule" d="M60 55q1-6 6-7"/>';
  else{
    broto='<path class="msc-caule" d="M60 56C60 50 59 '+(topo+6)+' 60 '+topo+'"/>';
    if(f===1)broto+=mascoteFolha(60,topo+4,-30,13);
    if(f>=2){const L=f>=3?18:14;broto+=mascoteFolha(60,topo+8,-28,L)+mascoteFolha(60,topo+10,208,L);}
    if(f===3)broto+=mascoteFolha(60,topo+2,-62,10);
    if(f===4)broto+='<ellipse class="msc-botao" cx="60" cy="'+(topo-5)+'" rx="5" ry="7"/>';
    if(f===5){let p='';for(let i=0;i<5;i++){const a=(i*72-90)*Math.PI/180;p+='<circle class="msc-petala" cx="'+(60+7*Math.cos(a)).toFixed(1)+'" cy="'+(topo-7+7*Math.sin(a)).toFixed(1)+'" r="6"/>';}
      broto+=p+'<circle class="msc-miolo" cx="60" cy="'+(topo-7)+'" r="4.5"/>';}
  }
  const olho=(x)=>humor==="feliz"?'<path class="msc-traco" d="M'+(x-4.5)+' 81q4.5-6 9 0"/>':
    humor==="cochilando"?'<path class="msc-traco" d="M'+(x-4.5)+' 80q4.5 4 9 0"/>':
    '<circle class="msc-olho" cx="'+x+'" cy="80" r="4.2"/><circle cx="'+(x+1.3)+'" cy="78.6" r="1.4" fill="#fff"/>';
  const boca=humor==="feliz"?'<path class="msc-traco" d="M54 89q6 6 12 0"/>':humor==="cochilando"?'<ellipse class="msc-olho" cx="60" cy="90" rx="2.2" ry="1.6"/>':'<path class="msc-traco" d="M55 89q5 3.5 10 0"/>';
  const zz=humor==="cochilando"?'<text class="msc-z" x="88" y="54" font-size="13">z</text><text class="msc-z" x="97" y="42" font-size="10">z</text>':'';
  return '<svg class="msc-svg '+esc_(humor)+'" viewBox="0 0 120 124" width="'+size+'" height="'+size+'" role="img" aria-label="'+esc_(rotulo||"Mascote")+'">'+
    '<ellipse cx="60" cy="116" rx="28" ry="4" fill="#000" opacity=".1"/>'+
    '<g class="msc-bicho" transform="translate(60 114) scale('+sc+') translate(-60 -114)">'+
      '<g class="msc-corpo">'+broto+
        '<ellipse cx="46" cy="111" rx="8" ry="4.5" fill="'+c.borda+'"/><ellipse cx="74" cy="111" rx="8" ry="4.5" fill="'+c.borda+'"/>'+
        '<ellipse cx="60" cy="84" rx="34" ry="30" fill="'+c.corpo+'" stroke="'+c.borda+'" stroke-width="2"/>'+
        '<ellipse cx="60" cy="94" rx="20" ry="13" fill="#fff" opacity=".35"/>'+
        '<ellipse cx="40" cy="89" rx="5" ry="3" fill="#F28B82" opacity=".55"/><ellipse cx="80" cy="89" rx="5" ry="3" fill="#F28B82" opacity=".55"/>'+
        olho(48)+olho(72)+boca+
      '</g></g>'+zz+'</svg>';
}

/* ---------- iniciais coloridas no lugar de foto (painel). Com o olhinho fechado, nada de iniciais ---------- */
const CORES_AV=["#3A6884","#8F6650","#56704E","#6A5899","#9C5166","#4A5663","#7A5F00","#5C3A28"];
function avatar(p,s){
  const priv=document.documentElement.classList.contains("privado");
  const ini=priv?"•":String(p&&p.name||"?").trim().split(/\s+/).filter(Boolean).map(w=>w[0]).slice(0,2).join("").toUpperCase()||"?";
  let h=0;for(const c of String(p&&p.id||""))h=(h*31+c.charCodeAt(0))>>>0;
  return '<span class="avatar" aria-hidden="true" style="width:'+s+'px;height:'+s+'px;font-size:'+Math.round(s*.36)+'px;background:'+CORES_AV[h%CORES_AV.length]+'">'+esc(ini)+'</span>';
}
/* humor dia a dia (0 = sem registro): linha só entre dias seguidos, ponto colorido de calmo a difícil */
function humorLinha(v,alto){
  const H=alto||44,W=4+v.length*12+4,y=n=>6+((5-n)/4)*(H-12),x=i=>4+i*12+6;
  const seg=[];let cur="";
  v.forEach((n,i)=>{if(n)cur+=(cur?" L":"M")+x(i)+" "+y(n);else if(cur){seg.push(cur);cur="";}});if(cur)seg.push(cur);
  return '<svg class="humor-linha" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Humor nos últimos '+v.length+' dias, de 1 a 5">'+
    seg.map(d=>'<path d="'+d+'" class="traco"/>').join("")+v.map((n,i)=>n?'<circle cx="'+x(i)+'" cy="'+y(n)+'" r="'+(i===v.length-1?4:2.6)+'" class="pt '+humorClass(n)+'"/>':'').join("")+'</svg>';
}
/* anel do quanto do plano já foi feito */
function anel(pct,s){
  s=s||36;const r=(s-5)/2,c=2*Math.PI*r;
  return '<svg width="'+s+'" height="'+s+'" viewBox="0 0 '+s+' '+s+'" class="anel" role="img" aria-label="'+pct+'% do plano"><circle cx="'+s/2+'" cy="'+s/2+'" r="'+r+'" class="anel-fundo"/>'+
    '<circle cx="'+s/2+'" cy="'+s/2+'" r="'+r+'" class="anel-feito" stroke-dasharray="'+(c*pct/100).toFixed(1)+' '+c.toFixed(1)+'" transform="rotate(-90 '+s/2+' '+s/2+')"/>'+
    '<text x="50%" y="54%" text-anchor="middle" dominant-baseline="middle" class="anel-txt">'+pct+'</text></svg>';
}

/* ---------- avisos na tela ---------- */
function toast(msg){
  let box=document.getElementById("toasts");
  if(!box){box=document.createElement("div");box.id="toasts";box.className="toasts";box.setAttribute("aria-live","polite");document.body.appendChild(box);}
  box.replaceChildren(); // só o aviso mais recente fica na tela
  const t=document.createElement("div");t.className="toast";t.textContent=msg;box.appendChild(t);
  setTimeout(()=>t.remove(),4200);
}

/* ---------- efeitos de comemoração ---------- */
const COLORS=["#F2B138","#EF6F53","#3CC2AE","#6C8CF5","#E86BB0","#8DD35F"];
function celebrate(kind){
  if(matchMedia("(prefers-reduced-motion: reduce)").matches)return;
  let cv=document.getElementById("fx");
  if(!cv){cv=document.createElement("canvas");cv.id="fx";document.body.appendChild(cv);}
  cv.hidden=false;
  const ctx=cv.getContext("2d"),dpr=Math.min(2,window.devicePixelRatio||1);
  const W=innerWidth,H=innerHeight;cv.width=W*dpr;cv.height=H*dpr;ctx.setTransform(dpr,0,0,dpr,0,0);
  const rnd=(a,b)=>a+Math.random()*(b-a),col=()=>COLORS[Math.floor(Math.random()*COLORS.length)];
  let parts=[];const rockets=[];const start=performance.now();
  if(kind==="confete"){
    for(let i=0;i<180;i++)parts.push({x:rnd(0,W),y:rnd(-H,-10),vx:rnd(-1,1),vy:rnd(2,5),r:rnd(0,6),vr:rnd(-.2,.2),w:rnd(6,10),h:rnd(10,16),c:col(),ph:rnd(0,6)});
  }else if(kind==="baloes"){
    for(let i=0;i<22;i++)parts.push({x:rnd(20,W-20),y:H+rnd(40,H*.8),vy:rnd(1.6,3.2),rad:rnd(20,32),c:col(),ph:rnd(0,6)});
  }else{
    for(let i=0;i<7;i++)rockets.push({x:rnd(W*.15,W*.85),y:H,ty:rnd(H*.15,H*.45),t0:i*380,c:col(),boom:false});
  }
  function frame(now){
    const el=now-start;ctx.clearRect(0,0,W,H);
    if(kind==="confete"){
      parts.forEach(p=>{p.ph+=.05;p.x+=p.vx+Math.sin(p.ph)*.8;p.y+=p.vy;p.r+=p.vr;
        ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.r);ctx.fillStyle=p.c;ctx.fillRect(-p.w/2,-p.h/2,p.w,p.h*Math.abs(Math.cos(p.ph)));ctx.restore();});
      parts=parts.filter(p=>p.y<H+30);
    }else if(kind==="baloes"){
      parts.forEach(p=>{p.ph+=.03;p.y-=p.vy;const x=p.x+Math.sin(p.ph)*14;
        ctx.strokeStyle="rgba(120,120,120,.7)";ctx.lineWidth=1.2;ctx.beginPath();ctx.moveTo(x,p.y+p.rad*1.2);
        ctx.quadraticCurveTo(x+Math.sin(p.ph*2)*10,p.y+p.rad*2,x,p.y+p.rad*3);ctx.stroke();
        ctx.fillStyle=p.c;ctx.beginPath();ctx.ellipse(x,p.y,p.rad*.85,p.rad*1.05,0,0,Math.PI*2);ctx.fill();
        ctx.beginPath();ctx.moveTo(x-5,p.y+p.rad*1.2);ctx.lineTo(x+5,p.y+p.rad*1.2);ctx.lineTo(x,p.y+p.rad*1.02);ctx.fill();
        ctx.fillStyle="rgba(255,255,255,.45)";ctx.beginPath();ctx.ellipse(x-p.rad*.3,p.y-p.rad*.4,p.rad*.15,p.rad*.28,-.5,0,Math.PI*2);ctx.fill();});
      parts=parts.filter(p=>p.y>-p.rad*4);
    }else{
      rockets.forEach(r=>{
        if(el<r.t0||r.boom)return;
        r.y-=9;ctx.fillStyle=r.c;ctx.beginPath();ctx.arc(r.x,r.y,3,0,Math.PI*2);ctx.fill();
        if(r.y<=r.ty){r.boom=true;for(let i=0;i<70;i++){const a=Math.PI*2*i/70,s=rnd(1.5,5);parts.push({x:r.x,y:r.y,vx:Math.cos(a)*s,vy:Math.sin(a)*s,life:1,c:Math.random()<.3?col():r.c});}}
      });
      parts.forEach(p=>{p.x+=p.vx;p.y+=p.vy;p.vy+=.06;p.vx*=.985;p.life-=.012;
        ctx.globalAlpha=Math.max(0,p.life);ctx.fillStyle=p.c;ctx.beginPath();ctx.arc(p.x,p.y,2.4,0,Math.PI*2);ctx.fill();});
      ctx.globalAlpha=1;parts=parts.filter(p=>p.life>0);
    }
    const busy=parts.length||rockets.some(r=>!r.boom);
    if(busy&&el<9000)requestAnimationFrame(frame);else{ctx.clearRect(0,0,W,H);cv.hidden=true;}
  }
  requestAnimationFrame(frame);
}

/* ---------- horário fixo com histórico ----------
   agenda_horarios guarda o horário de agora (inicio, frequencia, hora) e, em "anteriores", os horários que valeram antes:
   [{inicio, ate, frequencia, hora}]. Quando a paciente muda de dia ou de hora no meio do processo, o horário antigo
   vale até a véspera da primeira sessão no novo: as sessões de antes continuam na Agenda (e nas contas do Financeiro)
   como foram. Banco sem a coluna (schema.sql ainda não rodado): funciona como antes, sem guardar o antigo. */
const DATA_RE=/^\d{4}-\d{2}-\d{2}$/;
let semHistorico=false;
const horaCurta=h=>String(h||"").slice(0,5);
function normAnteriores(x){
  return (Array.isArray(x)?x:[]).filter(p=>p&&DATA_RE.test(String(p.inicio||""))&&DATA_RE.test(String(p.ate||""))&&p.inicio<=p.ate)
    .map(p=>({inicio:p.inicio,ate:p.ate,frequencia:p.frequencia==="quinzenal"?"quinzenal":"semanal",hora:horaCurta(p.hora)}))
    .sort((a,b)=>a.inicio<b.inicio?-1:1).slice(-40);
}
const semColuna=e=>!!e&&(e.code==="42703"||e.code==="PGRST204"||/anteriores/.test(String(e.message||"")));
// lê os horários (com o histórico, se o banco já tem a coluna); devolve as linhas com anteriores normalizados
async function lerHorarios(sb){
  let {data,error}=await sb.from("agenda_horarios").select("patient_id,frequencia,inicio,hora,anteriores");
  if(error&&semColuna(error)){semHistorico=true;({data,error}=await sb.from("agenda_horarios").select("patient_id,frequencia,inicio,hora"));}
  else if(!error)semHistorico=false;
  if(error)throw error;
  return (data||[]).map(h=>({...h,anteriores:normAnteriores(h.anteriores)}));
}
// grava um horário; sem a coluna no banco, grava sem o histórico e avisa (semHistorico)
async function salvarHorario(sb,row){
  const r={patient_id:row.patient_id,frequencia:row.frequencia,inicio:row.inicio,hora:row.hora||null};
  if(!semHistorico){
    const {error}=await sb.from("agenda_horarios").upsert({...r,anteriores:normAnteriores(row.anteriores)},{onConflict:"patient_id"});
    if(!error||!semColuna(error))return {error,semHistorico:false};
    semHistorico=true;
  }
  const {error}=await sb.from("agenda_horarios").upsert(r,{onConflict:"patient_id"});
  return {error,semHistorico:true};
}
const diasEntre=(a,b)=>Math.round((keyDate(b)-keyDate(a))/864e5);
// o dia da semana, a hora, a frequência e (no quinzenal) a semana: mudou algum? então é outro horário
function mesmoHorario(a,b){
  if(!a||!b||a.frequencia!==b.frequencia||horaCurta(a.hora)!==horaCurta(b.hora))return false;
  const d=diasEntre(a.inicio,b.inicio);return d%(a.frequencia==="quinzenal"?14:7)===0;
}
/* atual: o horário de agora (ou null); novo: {patient_id, frequencia, inicio, hora}; modo: "apartir" (o antigo vale até a
   véspera de novo.inicio), "corrigir" (estava errado desde o começo) ou "auto" (a partir, se a data é depois do começo
   e o horário mudou). Devolve {row, guardou} ou {erro}. */
function mudarHorario(atual,novo,modo){
  const ant=normAnteriores(atual&&atual.anteriores);
  const base={patient_id:novo.patient_id,frequencia:novo.frequencia==="quinzenal"?"quinzenal":"semanal",inicio:novo.inicio,hora:novo.hora||null};
  if(!DATA_RE.test(String(base.inicio||"")))return {erro:"Escolha a data da primeira sessão: é ela que dá o dia da semana."};
  if(modo==="auto")modo=atual&&atual.inicio&&base.inicio>atual.inicio&&!mesmoHorario(atual,base)?"apartir":"corrigir";
  if(modo==="apartir"&&atual&&atual.inicio){
    if(base.inicio<=atual.inicio)return {erro:"A primeira sessão no horário novo precisa ser depois de "+keyDate(atual.inicio).toLocaleDateString("pt-BR")+" (quando começou o horário de agora)."};
    if(mesmoHorario(atual,base))return {erro:"O dia, a hora e a frequência continuam os mesmos: não há o que mudar a partir dessa data."};
    return {row:{...base,anteriores:[...ant,{inicio:atual.inicio,ate:shiftKey(base.inicio,-1),frequencia:atual.frequencia,hora:horaCurta(atual.hora)}]},guardou:true};
  }
  // corrigir: os horários antigos que passam do novo começo são cortados na véspera
  const fim=shiftKey(base.inicio,-1);
  return {row:{...base,anteriores:ant.filter(p=>p.inicio<=fim).map(p=>p.ate>fim?{...p,ate:fim}:p)},guardou:false};
}
// todos os períodos de um horário, do mais antigo ao de agora: [{inicio, ate|null, frequencia, hora}]
const periodosHorario=h=>!h?[]:[...normAnteriores(h.anteriores),...(h.inicio?[{inicio:h.inicio,ate:null,frequencia:h.frequencia,hora:horaCurta(h.hora)}]:[])];
const SEMANA_PL=["domingos","segundas","terças","quartas","quintas","sextas","sábados"];
const horarioTxt=p=>SEMANA_PL[keyDate(p.inicio).getDay()]+(p.hora?", "+horaCurta(p.hora):"")+" · "+(p.frequencia||"semanal");

/* ---------- anamnese de cada psicóloga ----------
   As perguntas padrão ficam em anamnese-campos.js; cada psicóloga esconde as que não usa e acrescenta as dela (em temas
   que já existem ou novos). Modelo: {ocultas: [chaves padrão escondidas], extras: [{k:"x_…", g: tema, l: pergunta,
   t: longo|curto|data|uma|varias, o: [opções], fora: true se ela tirou}]}. Fica na conta dela e vai na config de cada
   paciente (o link da anamnese lê de lá). Pergunta tirada não se apaga: a resposta que já existe continua na ficha. */
const AN_TIPOS=[["longo","Texto longo"],["curto","Texto curto"],["data","Data"],["uma","Escolher uma opção"],["varias","Marcar várias opções"]];
function normAnamneseModelo(x){
  if(!x||typeof x!=="object")return null;
  const t=(v,n)=>String(v==null?"":v).trim().slice(0,n),vistos=new Set();
  const ocultas=[...new Set((Array.isArray(x.ocultas)?x.ocultas:[]).map(k=>t(k,40)).filter(k=>/^[a-z0-9_]{1,40}$/.test(k)))].slice(0,80);
  const extras=(Array.isArray(x.extras)?x.extras:[]).filter(e=>e&&/^x_[a-z0-9]{3,20}$/.test(String(e.k))&&!vistos.has(e.k)&&vistos.add(e.k)).map(e=>{
    const tp=AN_TIPOS.some(([k])=>k===e.t)?e.t:"longo";
    const o=tp==="uma"||tp==="varias"?[...new Set((Array.isArray(e.o)?e.o:[]).map(v=>t(v,80)).filter(Boolean))].slice(0,20):[];
    return {k:e.k,g:t(e.g,60)||"Outras perguntas",l:t(e.l,300),t:tp,...(o.length?{o}:{}),...(e.fora===true?{fora:true}:{})};
  }).filter(e=>e.l).slice(0,60);
  return ocultas.length||extras.length?{ocultas,extras}:null;
}
/* Os temas da anamnese, no formato das padrão: [[tema, [[chave, pergunta, tipo, opções]]]]. tipo: "" texto longo, "short",
   "date", "email", "uma", "varias". Temas novos entram antes do último padrão (o de fechamento). Com "respostas",
   também o que já tem resposta (escondida ou tirada depois): na ficha nada some. Tema sem pergunta fica, vazio. */
function anamneseGrupos(Q,modelo,respostas){
  const m=normAnamneseModelo(modelo)||{ocultas:[],extras:[]},oc=new Set(m.ocultas);
  const tem=k=>!!respostas&&String(respostas[k]==null?"":respostas[k]).trim()!=="";
  const tipo=t=>t==="curto"?"short":t==="data"?"date":t==="longo"?"":t;
  const grupos=(Q||[]).map(([g,fs])=>[g,fs.filter(([k])=>!oc.has(k)||tem(k)).map(f=>f.slice())]),novos=[];
  m.extras.filter(e=>!e.fora||tem(e.k)).forEach(e=>{
    let gr=grupos.find(([g])=>g===e.g)||novos.find(([g])=>g===e.g);
    if(!gr){gr=[e.g,[]];novos.push(gr);}
    gr[1].push([e.k,e.l,tipo(e.t),e.o||[]]);
  });
  return grupos.length?[...grupos.slice(0,-1),...novos,grupos[grupos.length-1]]:novos;
}
// todas as chaves que podem chegar pelo link (padrão e as dela, mesmo tiradas)
const anamneseChaves=(Q,modelo)=>[...(Q||[]).flatMap(g=>g[1].map(f=>f[0])),...((normAnamneseModelo(modelo)||{extras:[]}).extras.map(e=>e.k))];

// olhinho do painel fechado (para gravar a tela): nomes de pacientes viram asteriscos
const pv=s=>document.documentElement.classList.contains("privado")?"******":s;
window.Trilha={temTrilha,pv,CELEB_LABEL,EMPTY_CONFIG,TEMAS,aplicarTema,temaValido,DEFAULT_CONFIG,REALIDADE_SCALE,todayKey,shiftKey,keyDate,dayLabel,normConfig,byPoints,bySuds,dayPoints,rawPoints,totalPoints,
  nearWindow,sortedRewards,rewardStatus,rewardCycle,nextUp,nearest,pickStyle,esc,sudsChip,sudsClass,realidadeShort,realidadeHistory,
  weekStart,periodRange,periodStats,comparePeriods,HUMOR,EMOCOES,normHumor,humorLabel,humorClass,humorFace,normNome,casaNome,
  AN_TIPOS,normAnamneseModelo,anamneseGrupos,anamneseChaves,lerHorarios,salvarHorario,mudarHorario,periodosHorario,normAnteriores,mesmoHorario,horarioTxt,horSemHistorico:()=>semHistorico,
  ESCALAS,temEscala,normEscalas,ESCALA_CADA,escalaCadaTxt,escalaProxima,escalaPendente,respostasValidas,pontuarEscala,alertaEscala,EXERCICIOS,temExercicio,normExercicios,normRegistro,valorCampo,
  normMateriais,MODELO_CAMPOS,normModeloApp,
  MASCOTE_CORES,MASCOTE_FASES,MASCOTE_FRASES,mascoteDias,mascoteEstado,mascoteCor,mascoteSVG,
  avatar,humorLinha,anel,
  scoreHTML,nudgeHTML,rewardsHTML,weekHTML,toast,celebrate};
})();
