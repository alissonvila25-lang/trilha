/* Ferramenta Anamnese: cada psicóloga monta a anamnese do jeito dela. Esconde as perguntas padrão que não usa, cria as
   suas (texto longo ou curto, data, escolher uma opção, marcar várias) em temas que já existem ou novos, e vê como a
   paciente vê (anamnese.html?previa=1). Salva sozinho: na conta dela (user_metadata.anamnese) e na config de cada
   paciente (config.anamnese), que é de onde o link lê. Pergunta tirada fica guardada como "fora": a resposta que já
   existe continua na ficha, e dá para voltar a usar. */
(function(){
"use strict";
const T=window.Trilha,esc=T.esc,Q=window.TRILHA_ANAMNESE;
const SO_FICHA=new Set(["assinale"]); // a padrão de marcar veio sem as opções: não vai para o link
const MAX_LINK=80; // patient_send_anamnese aceita até 80 respostas
const M={sb:null,todas:[],modelo:{ocultas:[],extras:[]},form:null,salvando:false,pendente:false,erro:false};
const tipoNome=t=>(T.AN_TIPOS.find(([k])=>k===t)||[,"Texto longo"])[1];
const tipoPadrao=t=>t==="short"||t==="email"?"Texto curto":t==="date"?"Data":"Texto longo";
const novaChave=()=>"x_"+Math.random().toString(36).slice(2,8)+Date.now().toString(36).slice(-3);
const norm=()=>T.normAnamneseModelo(M.modelo);
// quantas perguntas vão para o link
function noLink(){
  const oc=new Set(M.modelo.ocultas);
  return Q.reduce((n,[,fs])=>n+fs.filter(([k])=>!oc.has(k)&&!SO_FICHA.has(k)).length,0)+M.modelo.extras.filter(e=>!e.fora).length;
}
const temas=()=>T.anamneseGrupos(Q,M.modelo).map(([g])=>g);

function formHTML(){
  const f=M.form,ts=temas(),escolha=f.t==="uma"||f.t==="varias";
  return '<form class="anm-form" id="anm-form"><h4>'+(f.k?"Editar pergunta":"Nova pergunta")+'</h4>'+
    '<label>Pergunta<textarea id="anm-l" rows="2" maxlength="300" required>'+esc(f.l||"")+'</textarea></label>'+
    '<div class="fin-campos"><label>Tipo de resposta<select id="anm-t">'+T.AN_TIPOS.map(([k,l])=>'<option value="'+k+'"'+(f.t===k?" selected":"")+'>'+l+'</option>').join("")+'</select></label>'+
      '<label>Tema<select id="anm-g">'+ts.map(g=>'<option'+(f.g===g?" selected":"")+'>'+esc(g)+'</option>').join("")+'<option value="__novo"'+(f.g==="__novo"?" selected":"")+'>Tema novo…</option></select></label>'+
      '<label id="anm-gnovo-l"'+(f.g==="__novo"?'':' hidden')+'>Nome do tema novo<input id="anm-gnovo" maxlength="60" value="'+esc(f.gnovo||"")+'" placeholder="ex.: Relacionamentos"></label></div>'+
    '<label id="anm-o-l"'+(escolha?'':' hidden')+'>Opções (uma por linha)<textarea id="anm-o" rows="4" placeholder="Ansiedade&#10;Tristeza&#10;Insônia">'+esc((f.o||[]).join("\n"))+'</textarea></label>'+
    '<div class="btns"><button class="btn cx-small" type="submit">'+(f.k?"Salvar":"Criar pergunta")+'</button><button class="btn ghost cx-small" type="button" data-anm="cancelar">Cancelar</button></div></form>';
}
function html(){
  const oc=new Set(M.modelo.ocultas),ext=M.modelo.extras,n=noLink();
  const status=M.erro?'<span class="anm-st erro">Não consegui salvar. Confira a internet: tento de novo na próxima mudança.</span>'
    :M.salvando||M.pendente?'<span class="anm-st">Salvando…</span>':'<span class="anm-st">Salvo · '+n+' pergunta'+(n===1?'':'s')+' no link</span>';
  const linha=(k,l,tipo,cls,botoes)=>'<li class="anm-q'+(cls?" "+cls:"")+'"><span class="anm-l">'+esc(l)+' <span class="tag">'+esc(tipo)+'</span></span><span class="anm-b">'+botoes+'</span></li>';
  const grupos=temas().map(g=>{
    const base=(Q.find(([x])=>x===g)||[,[]])[1],minhas=ext.filter(e=>e.g===g&&!e.fora);
    const editando=M.form&&!M.form.k&&M.form.gOrig===g;
    return '<section class="panel anm-grupo"><h3>'+esc(g)+'</h3><ul class="anm-lista">'+
      base.map(([k,l,t])=>SO_FICHA.has(k)?linha(k,l,"Só na ficha","oculta",'<span class="muted anm-nota">vai sem as opções; crie a sua de marcar</span>')
        :linha(k,l,tipoPadrao(t),oc.has(k)?"oculta":"",'<button class="btn ghost cx-small" data-anm="'+(oc.has(k)?"mostrar":"ocultar")+'" data-k="'+k+'" aria-pressed="'+!oc.has(k)+'">'+(oc.has(k)?"Escondida · mostrar":"Esconder")+'</button>')).join("")+
      minhas.map(e=>M.form&&M.form.k===e.k?'<li class="anm-q anm-editando">'+formHTML()+'</li>'
        :linha(e.k,e.l,tipoNome(e.t)+(e.o?" · "+e.o.length+" opções":""),"minha",'<button class="btn ghost cx-small" data-anm="editar" data-k="'+e.k+'">Editar</button><button class="btn ghost cx-small" data-anm="tirar" data-k="'+e.k+'">Tirar</button>')).join("")+
      '</ul>'+(editando?formHTML():'<button class="linkish anm-nova" data-anm="nova" data-g="'+esc(g)+'">+ Pergunta em '+esc(g)+'</button>')+'</section>';
  }).join("");
  const tiradas=ext.filter(e=>e.fora);
  return '<section class="panel"><p class="hint">Estas são as perguntas do link de anamnese que você envia para a paciente (em <b>Link, app e cadastro</b>, na ficha) e da Anamnese na ficha. '+
      'Esconda as padrão que você não usa e crie as suas. No link aparece um tema por vez, com <b>Continuar</b>, como num formulário. Salva sozinho e vale para todas as pacientes.</p>'+
    '<div class="btns anm-topo"><a class="btn ghost" href="anamnese.html?previa=1" target="_blank" rel="noopener" data-anm="previa">Ver como a paciente vê</a>'+
      (M.form&&!M.form.k&&M.form.gOrig==="__topo"?'':'<button class="btn ghost" data-anm="nova" data-g="__topo">+ Pergunta ou tema novo</button>')+status+'</div>'+
    (M.form&&!M.form.k&&M.form.gOrig==="__topo"?formHTML():'')+'</section>'+
    grupos+
    (tiradas.length?'<section class="panel anm-grupo"><h3>Perguntas que você tirou</h3><p class="hint">Não vão mais para o link. As respostas que já existem continuam na ficha de cada paciente.</p><ul class="anm-lista">'+
      tiradas.map(e=>linha(e.k,e.l,e.g,"oculta",'<button class="btn ghost cx-small" data-anm="voltar-usar" data-k="'+e.k+'">Voltar a usar</button>')).join("")+'</ul></section>':'');
}
function pintar(){const el=document.getElementById("anm-root");if(el)el.innerHTML=html();}
function previa(){try{localStorage.setItem("anamnese-modelo-previa",JSON.stringify(norm()));}catch(_){}}

// grava na conta e na config de cada paciente; mudanças seguidas viram uma gravação só
let timer=null;
function salvar(){
  previa();M.pendente=true;M.erro=false;pintar();
  clearTimeout(timer);timer=setTimeout(gravar,700);
}
async function gravar(){
  if(M.salvando){timer=setTimeout(gravar,400);return;}
  M.salvando=true;M.pendente=false;
  const modelo=norm();
  window.TRILHA_ANAMNESE_MODELO=modelo;
  let falhou=false;
  try{const {error}=await M.sb.auth.updateUser({data:{anamnese:modelo}});if(error)falhou=true;}catch(_){falhou=true;}
  for(const p of M.todas){
    const atual=JSON.stringify(T.normAnamneseModelo(p.config&&p.config.anamnese)),novo=JSON.stringify(modelo);
    if(atual===novo)continue;
    const config={...p.config};if(modelo)config.anamnese=modelo;else delete config.anamnese;
    try{const r=await M.sb.from("patients").update({config}).eq("id",p.id);if(r.error)falhou=true;else p.config=T.normConfig(config);}catch(_){falhou=true;}
  }
  M.salvando=false;M.erro=falhou;pintar();
}

document.addEventListener("click",e=>{
  const b=e.target.closest("[data-anm]");if(!b||!document.getElementById("anm-root"))return;
  const a=b.dataset.anm,k=b.dataset.k;
  if(a==="previa"){previa();return;} // o link abre a prévia em outra aba
  if(a==="ocultar"||a==="mostrar"){
    const s=new Set(M.modelo.ocultas);if(a==="ocultar")s.add(k);else s.delete(k);
    if(a==="mostrar"&&noLink()>=MAX_LINK){T.toast("O link aceita até "+MAX_LINK+" perguntas. Esconda outra antes.");return;}
    M.modelo.ocultas=[...s];salvar();return;
  }
  if(a==="nova"){const g=b.dataset.g;M.form={gOrig:g,g:g==="__topo"?(temas()[0]||"__novo"):g,t:"longo",l:"",o:[]};pintar();const el=document.getElementById("anm-l");if(el)el.focus();return;}
  if(a==="editar"){const x=M.modelo.extras.find(e=>e.k===k);if(!x)return;M.form={k,g:x.g,t:x.t,l:x.l,o:x.o||[]};pintar();return;}
  if(a==="cancelar"){M.form=null;pintar();return;}
  if(a==="tirar"||a==="voltar-usar"){
    if(a==="voltar-usar"&&noLink()>=MAX_LINK){T.toast("O link aceita até "+MAX_LINK+" perguntas. Esconda outra antes.");return;}
    M.modelo.extras=M.modelo.extras.map(e=>e.k!==k?e:a==="tirar"?{...e,fora:true}:(({fora,...r})=>r)(e));
    if(a==="tirar")T.toast("Pergunta tirada do link. Respostas que já existem continuam na ficha.");
    salvar();return;
  }
});
document.addEventListener("change",e=>{
  if(e.target.id==="anm-t"){const l=document.getElementById("anm-o-l");if(l)l.hidden=!(e.target.value==="uma"||e.target.value==="varias");return;}
  if(e.target.id==="anm-g"){const l=document.getElementById("anm-gnovo-l");if(l){l.hidden=e.target.value!=="__novo";if(!l.hidden)document.getElementById("anm-gnovo").focus();}}
});
document.addEventListener("submit",e=>{
  if(e.target.id!=="anm-form")return;
  e.preventDefault();
  const v=id=>(document.getElementById(id)||{}).value||"";
  const l=v("anm-l").trim(),t=v("anm-t"),gSel=v("anm-g"),g=(gSel==="__novo"?v("anm-gnovo"):gSel).trim();
  const o=[...new Set(v("anm-o").split("\n").map(x=>x.trim()).filter(Boolean))];
  if(!l){T.toast("Escreva a pergunta.");return;}
  if(!g){T.toast("Dê um nome ao tema novo.");return;}
  if((t==="uma"||t==="varias")&&o.length<2){T.toast("Escreva pelo menos duas opções, uma por linha.");return;}
  const f=M.form||{};
  if(!f.k&&noLink()>=MAX_LINK){T.toast("O link aceita até "+MAX_LINK+" perguntas. Esconda ou tire outra antes.");return;}
  const item={k:f.k||novaChave(),g,l,t,...(t==="uma"||t==="varias"?{o}:{})};
  M.modelo.extras=f.k?M.modelo.extras.map(x=>x.k===f.k?item:x):[...M.modelo.extras,item];
  M.form=null;salvar();
  T.toast(f.k?"Pergunta salva.":"Pergunta criada em “"+g+"”.");
});

window.TrilhaAnamneseModelo={
  html(){return '<div id="anm-root" class="anm">'+html()+'</div>';},
  mount(ctx){
    M.sb=ctx.sb;M.todas=ctx.todas||[];M.form=null;M.erro=false;
    const m=T.normAnamneseModelo(window.TRILHA_ANAMNESE_MODELO);
    M.modelo=m?{ocultas:[...m.ocultas],extras:m.extras.map(x=>({...x}))}:{ocultas:[],extras:[]};
    previa();pintar();
  }
};
})();
