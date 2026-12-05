/* Anamnese que a paciente preenche pelo link anamnese.html?p=CODIGO (o mesmo código do app dela).
   As perguntas são as da psicóloga (as padrão que ela não escondeu e as que ela criou: config.anamnese), um tema por
   vez, com "Continuar", como num formulário: assim não parece um questionário enorme. Ela só envia: as respostas vão
   para patient_send_anamnese e o painel leva para a ficha. Nada da ficha volta para cá. O rascunho (e a parte em que
   ela parou) fica neste aparelho até ela enviar.
   anamnese.html?previa=1: a psicóloga vê como fica, com o modelo que está editando (guardado neste navegador), sem enviar. */
(function(){
"use strict";
const CFG=window.TRILHA_CONFIG,T=window.Trilha,esc=T.esc,Q=window.TRILHA_ANAMNESE;
// na planilha era uma lista de opções para marcar, que não veio junto: fica de fora (a psicóloga pode criar a dela)
const SKIP=new Set(["assinale"]);
const params=new URLSearchParams(location.search);
const previa=params.get("previa")==="1";
const token=(params.get("p")||"").trim().toUpperCase();
const KEY="anamnese-rascunho-"+(previa?"previa":token),KEY_PARTE=KEY+"-parte";
const root=document.getElementById("form-root");
let grupos=[],parte=0,retomar=0;

async function rpc(fn,args){
  const headers={"apikey":CFG.SUPABASE_ANON_KEY,"Content-Type":"application/json"};
  // a chave antiga (eyJ…) também vai no Authorization; a nova (sb_publishable_) não pode
  if(CFG.SUPABASE_ANON_KEY.startsWith("eyJ"))headers.Authorization="Bearer "+CFG.SUPABASE_ANON_KEY;
  const r=await fetch(CFG.SUPABASE_URL.replace(/\/+$/,"")+"/rest/v1/rpc/"+fn,{method:"POST",headers,body:JSON.stringify(args)});
  const body=await r.json().catch(()=>null);
  if(!r.ok){const e=new Error((body&&body.message)||"http "+r.status);e.server=true;throw e;}
  return body;
}

let draft={};
try{draft=JSON.parse(localStorage.getItem(KEY)||"{}")||{};}catch(_){draft={};}
// abre na apresentação; "Continuar de onde parei" leva à parte em que ela estava
try{retomar=Math.max(0,Number(localStorage.getItem(KEY_PARTE))||0);}catch(_){retomar=0;}
function saveDraft(){try{localStorage.setItem(KEY,JSON.stringify(draft));if(parte>0)localStorage.setItem(KEY_PARTE,String(parte));}catch(_){}}
function clearDraft(){try{localStorage.removeItem(KEY);localStorage.removeItem(KEY_PARTE);}catch(_){}}

const panel=html=>{root.innerHTML='<section class="panel">'+html+'</section>';};
const invalid=()=>panel('<h3>Link inválido</h3><p class="hint">Confira se o link está completo, do jeito que a sua psicóloga enviou. Se não der certo, peça um link novo para ela.</p>');

// o valor de uma resposta como texto (o que vai para a psicóloga): "marcar várias" vira "a; b; c"
const valor=k=>{const v=draft[k];return Array.isArray(v)?v.filter(Boolean).join("; "):String(v==null?"":v).trim();};
function control(k,type,opcoes){
  const v=draft[k];
  if(type==="uma"||type==="varias"){
    const sel=type==="uma"?[String(v||"")]:(Array.isArray(v)?v:[]);
    return '<div class="an-opcoes" role="'+(type==="uma"?"radiogroup":"group")+'">'+opcoes.map(o=>'<label class="an-op"><input type="'+(type==="uma"?"radio":"checkbox")+'" name="an-'+k+'" data-k="'+k+'" data-tipo="'+type+'" value="'+esc(o)+'"'+(sel.includes(o)?" checked":"")+'> <span>'+esc(o)+'</span></label>').join("")+'</div>';
  }
  const s=esc(String(v||""));
  if(type==="date")return '<input type="date" data-k="'+k+'" value="'+s+'">';
  if(type)return '<input type="'+(type==="email"?"email":"text")+'" data-k="'+k+'" value="'+s+'"'+(k==="cpf"?' inputmode="numeric"':'')+(type==="email"?' autocomplete="email"':'')+'>';
  return '<textarea data-k="'+k+'" rows="3">'+s+'</textarea>';
}
const pergunta=([k,l,t,o])=>(t==="uma"||t==="varias")
  ?'<fieldset class="an-campo"><legend>'+esc(l)+(t==="varias"?' <span class="muted">(pode marcar mais de uma)</span>':'')+'</legend>'+control(k,t,o||[])+'</fieldset>'
  :'<label>'+esc(l)+control(k,t)+'</label>';
function render(){
  const total=grupos.length;parte=Math.min(Math.max(parte,0),total);
  const passo=parte===0?'':'<div class="an-passo" aria-live="polite"><span>Parte '+parte+' de '+total+'</span><span class="an-barra"><i style="width:'+Math.round(parte/total*100)+'%"></i></span></div>';
  let corpo;
  if(parte===0){
    corpo='<section class="panel"><h3>Antes de começar</h3><p class="hint">Estas perguntas ajudam a sua psicóloga a conhecer você. Responda com calma, do seu jeito. Pode deixar em branco o que não quiser responder agora.</p>'+
      '<p class="hint">São '+total+' partes curtas'+(total>1?' ('+grupos.map(([g])=>esc(g)).join(", ")+')':'')+'. Suas respostas vão só para ela. O que você escreve fica guardado neste aparelho até você enviar, então dá para parar e continuar depois.</p>'+
      (previa?'<p class="an-previa">Prévia: é assim que a paciente vê. Nada é enviado daqui.</p>':'')+'</section>'+
      '<div class="an-nav"><button class="btn" type="button" data-an="seguir" style="width:100%">'+(retomar>0||Object.keys(draft).length?"Continuar de onde parei":"Começar")+'</button></div>';
  }else{
    const [g,fs]=grupos[parte-1],ultima=parte===total;
    corpo='<section class="panel"><h3>'+esc(g)+'</h3><div class="an-fields">'+fs.map(pergunta).join("")+'</div></section>'+
      '<div class="an-nav"><button class="btn ghost" type="button" data-an="voltar">Voltar</button>'+
      (ultima?'<button class="btn" type="submit" id="an-send"'+(previa?' disabled title="Na prévia não se envia nada"':'')+'>Enviar para a psicóloga</button>'
        :'<button class="btn" type="button" data-an="seguir">Continuar</button>')+'</div>';
  }
  root.innerHTML='<form class="an-form" id="an-form" novalidate>'+passo+corpo+'</form>';
  root.querySelectorAll("textarea").forEach(grow);
}
function grow(t){t.style.height="auto";if(t.scrollHeight)t.style.height=(t.scrollHeight+2)+"px";}
function ir(n){parte=n;saveDraft();render();window.scrollTo(0,0);const f=root.querySelector("input,textarea");if(f&&parte>0)f.focus({preventScroll:true});}

root.addEventListener("click",e=>{
  const b=e.target.closest("[data-an]");if(!b)return;
  if(b.dataset.an==="seguir"){const n=parte===0&&retomar>0?Math.min(retomar,grupos.length):parte+1;retomar=0;ir(n);}
  else if(b.dataset.an==="voltar")ir(parte-1);
});
root.addEventListener("input",e=>{onInput(e.target);});
root.addEventListener("change",e=>{if(e.target.type==="radio"||e.target.type==="checkbox")onInput(e.target);});
function onInput(t){
  const k=t.dataset&&t.dataset.k;if(!k)return;
  if(t.dataset.tipo==="varias")draft[k]=[...root.querySelectorAll('input[name="an-'+k+'"]:checked')].map(x=>x.value);
  else if(t.dataset.tipo==="uma"){if(t.checked)draft[k]=t.value;}
  else draft[k]=t.value;
  saveDraft();
  if(t.tagName==="TEXTAREA")grow(t);
}
root.addEventListener("submit",async e=>{
  e.preventDefault();if(previa)return;
  const data={};
  grupos.forEach(([,fields])=>fields.forEach(([k])=>{const v=valor(k).slice(0,8000);if(v)data[k]=v;}));
  if(!Object.keys(data).length){T.toast("Responda pelo menos uma pergunta antes de enviar.");return;}
  const b=document.getElementById("an-send");b.disabled=true;b.textContent="Enviando…";
  try{
    const ok=await rpc("patient_send_anamnese",{p_token:token,p_data:data});
    if(!ok){invalid();return;}
    clearDraft();draft={};
    panel('<h3>Recebido!</h3><p>Obrigada por responder. Sua psicóloga vai ler antes da próxima sessão.</p><p class="hint">Se lembrar de mais alguma coisa, é só contar na sessão.</p>');
    window.scrollTo(0,0);
  }catch(err){
    b.disabled=false;b.textContent="Enviar para a psicóloga";
    T.toast(err.server&&/muitos envios/.test(err.message)?"Já recebemos vários envios hoje. Tente de novo amanhã ou fale com a sua psicóloga."
      :"Não consegui enviar. Confira a internet e tente de novo — suas respostas continuam aqui.");
  }
});
// as perguntas do modelo da psicóloga, sem as que não vão para o link e sem temas vazios
const montar=modelo=>T.anamneseGrupos(Q,modelo).map(([g,fs])=>[g,fs.filter(([k,,t,o])=>!SKIP.has(k)&&(!(t==="uma"||t==="varias")||(o&&o.length)))]).filter(([,fs])=>fs.length);

(async function start(){
  if(previa){
    let m=null;try{m=JSON.parse(localStorage.getItem("anamnese-modelo-previa")||"null");}catch(_){}
    document.getElementById("hello").textContent="Ficha de anamnese · prévia";
    grupos=montar(m);render();return;
  }
  if(!/^[A-Z0-9]{6,20}$/.test(token)){invalid();return;}
  let st;
  try{st=await rpc("patient_state",{p_token:token});}
  catch(_){panel('<h3>Sem conexão</h3><p class="hint">Não consegui abrir a ficha agora. Confira a internet e recarregue a página.</p>');return;}
  if(!st){invalid();return;}
  document.getElementById("hello").textContent="Ficha de anamnese · "+st.name;
  grupos=montar(st.config&&st.config.anamnese);
  render();
})();
})();
