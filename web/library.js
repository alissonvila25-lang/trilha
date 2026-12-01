/* Biblioteca da psicóloga: materiais gerais (não ligados a uma paciente), em PDF ou imagem, que abrem
   como apresentação. Arquivos no Storage do Supabase (bucket privado "biblioteca", pasta = id do login
   dela) e a lista em library_docs. PowerPoint/Canva entram exportados como PDF.
   O texto de cada página dos PDFs vai para library_pages, para a Consulta clínica (IA) poder procurar. */
(function(){
"use strict";
const T=window.Trilha,esc=T.esc;
const BUCKET="biblioteca",MAX=50*1024*1024;
const KINDS={"application/pdf":"PDF","image/png":"Imagem","image/jpeg":"Imagem","image/webp":"Imagem","image/gif":"Imagem"};
const PDFJS="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
// pasta: null = todas; "" = sem pasta. As pastas vazias que ela criou ficam na conta (user_metadata.lib_pastas) até receberem um material.
const L={sb:null,docs:null,error:false,busy:null,confirmDel:null,renaming:null,q:"",pasta:null,pastasVazias:[],novaPasta:false,renPasta:false,apagarPasta:false,hasPasta:false};

async function userId(){
  const {data}=await L.sb.auth.getSession();
  return data&&data.session&&data.session.user&&data.session.user.id;
}
const COLS="id,title,path,mime,size,created_at";
async function load(){
  try{
    // as pastas criadas ainda sem material ficam na conta
    try{const u=await L.sb.auth.getUser(),v=u&&u.data&&u.data.user&&u.data.user.user_metadata&&u.data.user.user_metadata.lib_pastas;L.pastasVazias=Array.isArray(v)?v.map(nomePasta).filter(Boolean):[];}catch(_){}
    let {data,error}=await L.sb.from("library_docs").select(COLS+",paginas_texto,pasta").order("created_at");
    L.hasPasta=!error;L.hasPages=!error;
    // banco ainda sem as colunas novas (schema.sql não rodado): a biblioteca continua funcionando, só sem pastas ou sem a Consulta
    if(error){({data,error}=await L.sb.from("library_docs").select(COLS+",paginas_texto").order("created_at"));L.hasPages=!error;}
    if(error)({data,error}=await L.sb.from("library_docs").select(COLS).order("created_at"));
    if(error)throw error;
    L.docs=(data||[]).sort((a,b)=>a.created_at<b.created_at?1:-1);L.error=false;
  }catch(_){L.error=true;}
  render();
}
const fmtSize=n=>n>=1048576?(n/1048576).toFixed(1).replace(".",",")+" MB":Math.max(1,Math.round(n/1024))+" KB";
const baseName=n=>n.replace(/\.[^.]+$/,"").replace(/[_]+/g," ").trim().slice(0,120)||"Sem título";
const ext=n=>{const m=/\.([a-z0-9]{1,5})$/i.exec(n);return m?"."+m[1].toLowerCase():"";};

function html(){return '<div id="lib-root"></div>';}
document.addEventListener("change",async e=>{
  const id=e.target.dataset&&e.target.dataset.libPasta;if(!id)return;
  const pasta=e.target.value||null,{error}=await L.sb.from("library_docs").update({pasta}).eq("id",id);
  if(error){T.toast("Não consegui salvar. Confira a internet e tente de novo.");return;}
  const d=(L.docs||[]).find(x=>x.id===id);if(d)d.pasta=pasta;
  await guardarVazias();render();T.toast(pasta?"Movido para "+pasta+".":"Agora sem pasta.");
});
const nomePasta=s=>String(s||"").replace(/\s+/g," ").trim().slice(0,60);
// as pastas que existem: as dos materiais e as criadas ainda vazias, em ordem alfabética
function pastas(){
  const n=new Set([...(L.docs||[]).map(d=>d.pasta).filter(Boolean),...L.pastasVazias]);
  return [...n].sort((a,b)=>a.localeCompare(b,"pt-BR",{sensitivity:"base"}));
}
async function guardarVazias(){
  const usadas=new Set((L.docs||[]).map(d=>d.pasta).filter(Boolean));
  L.pastasVazias=L.pastasVazias.filter(p=>!usadas.has(p));
  try{await L.sb.auth.updateUser({data:{lib_pastas:L.pastasVazias}});}catch(_){}
}
function pastasHTML(){
  if(!L.hasPasta||!L.docs)return "";
  const ps=pastas(),conta=p=>L.docs.filter(d=>(d.pasta||"")===p).length,chip=(v,l,n)=>'<button class="cx-chip" data-lib="pasta" data-arg="'+esc(v)+'" aria-pressed="'+(L.pasta===(v==="*"?null:v))+'"><span>'+esc(l)+'</span><small>'+n+'</small></button>';
  const atual=L.pasta;
  return '<div class="lib-pastas" aria-label="Pastas">'+chip("*","Todos",L.docs.length)+ps.map(p=>chip(p,p,conta(p))).join("")+
      (ps.length&&conta("")?chip("","Sem pasta",conta("")):"")+
      (L.novaPasta?'<span class="lib-nova"><input type="text" id="lib-pasta-nome" maxlength="60" placeholder="Nome da pasta" aria-label="Nome da pasta nova"><button class="btn cx-small" data-lib="pasta-criar">Criar</button><button class="btn ghost cx-small" data-lib="pasta-cancelar">Cancelar</button></span>'
        :'<button class="btn ghost cx-small" data-lib="pasta-nova">+ Nova pasta</button>')+'</div>'+
    (atual?'<div class="btns lib-pasta-acoes">'+(L.renPasta?'<input type="text" id="lib-pasta-ren" maxlength="60" value="'+esc(atual)+'" aria-label="Novo nome da pasta"><button class="btn cx-small" data-lib="pasta-ren-ok">Salvar</button><button class="btn ghost cx-small" data-lib="pasta-cancelar">Cancelar</button>'
      :'<button class="btn ghost cx-small" data-lib="pasta-ren">Renomear a pasta</button>'+(L.apagarPasta?'<button class="btn warn cx-small" data-lib="pasta-apagar-sim">Apagar a pasta? Os materiais ficam, sem pasta</button>':'<button class="btn ghost cx-small" data-lib="pasta-apagar">Apagar a pasta</button>'))+'</div>':'');
}
function pastaSel(d){
  if(!L.hasPasta)return "";
  const ps=pastas();
  return '<label class="lib-mover">Pasta<select data-lib-pasta="'+d.id+'"><option value="">Sem pasta</option>'+ps.map(p=>'<option value="'+esc(p)+'"'+(d.pasta===p?" selected":"")+'>'+esc(p)+'</option>').join("")+'</select></label>';
}
function render(){
  const root=document.getElementById("lib-root");if(!root)return;
  const q=L.q.trim().toLowerCase(),docs=(L.docs||[]).filter(d=>(!q||d.title.toLowerCase().includes(q))&&(q||L.pasta===null||(d.pasta||"")===L.pasta));
  root.innerHTML='<div class="panel"><h3>Biblioteca</h3>'+
      '<p class="hint">Seus materiais para as sessões, para usar com qualquer paciente. Aceita PDF e imagens, até 50 MB cada. '+
      'Apresentação do PowerPoint ou do Canva: salve como PDF e envie aqui — abre em tela cheia, uma página por vez.'+(L.pasta?' Os arquivos enviados agora entram na pasta <b>'+esc(L.pasta)+'</b>.':'')+'</p>'+
      '<div class="btns"><label class="btn'+(L.busy?" disabled":"")+'" style="cursor:pointer">+ Enviar arquivos<input type="file" id="lib-file" accept="application/pdf,image/png,image/jpeg,image/webp,image/gif" multiple hidden'+(L.busy?" disabled":"")+'></label>'+
        (L.busy?'<span class="muted" id="lib-busy">'+esc(L.busy)+'</span>':'')+'</div></div>'+
    (L.error?'<div class="panel"><p>Não consegui abrir a biblioteca. Confira a internet.</p><div class="btns"><button class="btn" data-lib="retry">Tentar de novo</button></div></div>'
    :L.docs==null?'<div class="panel"><p class="muted">Carregando…</p></div>'
    :!L.docs.length&&!L.pastasVazias.length?'<div class="panel"><p class="hint">Nada aqui ainda. Envie o primeiro material.</p>'+(L.hasPasta?'<div class="btns"><button class="btn ghost cx-small" data-lib="pasta-nova">+ Nova pasta</button></div>'+(L.novaPasta?pastasHTML():''):'')+'</div>'
    :pastasHTML()+(L.docs.length>6?'<input type="search" id="lib-q" placeholder="Procurar pelo nome" value="'+esc(L.q)+'" aria-label="Procurar na biblioteca" style="margin-bottom:12px">':'')+
     '<div class="lib-grid">'+docs.map(d=>{
      const kind=KINDS[d.mime]||"Arquivo",del=L.confirmDel===d.id,ren=L.renaming===d.id;
      return '<div class="panel lib-card"><div class="lib-top"><span class="lib-kind '+(kind==="PDF"?"pdf":"img")+'">'+kind+'</span>'+
          (ren?'<input type="text" id="lib-rename" value="'+esc(d.title)+'" maxlength="120" aria-label="Nome do material">':'<b class="lib-title">'+esc(d.title)+'</b>'+
           '<button class="'+(del?"btn warn cx-small":"icon-btn")+'" data-lib="del" data-id="'+d.id+'" aria-label="Apagar '+esc(d.title)+'">'+(del?"Apagar?":"×")+'</button>')+'</div>'+
        '<span class="muted lib-meta">'+fmtSize(d.size)+' · '+new Date(d.created_at).toLocaleDateString("pt-BR")+(q&&d.pasta?' · '+esc(d.pasta):'')+'</span>'+aiStatus(d)+pastaSel(d)+
        '<div class="btns">'+(ren?'<button class="btn cx-small" data-lib="rename-ok" data-id="'+d.id+'">Salvar</button><button class="btn ghost cx-small" data-lib="rename-no">Cancelar</button>'
          :'<button class="btn cx-small" data-lib="show" data-id="'+d.id+'">Apresentar</button>'+
           '<button class="btn ghost cx-small" data-lib="download" data-id="'+d.id+'">Baixar</button>'+
           '<button class="btn ghost cx-small" data-lib="rename" data-id="'+d.id+'">Renomear</button>')+'</div></div>';
    }).join("")+'</div>'+(docs.length?'':'<p class="hint">'+(q?'Nenhum material com esse nome.':'Nenhum material nesta pasta. Envie um com a pasta aberta, ou mude a pasta de um material pelo cartão dele.')+'</p>'));
  const r=document.getElementById("lib-rename")||document.getElementById("lib-pasta-nome")||document.getElementById("lib-pasta-ren");if(r){r.focus();r.select();}
}

// situação do PDF na Consulta clínica (só quando o banco já tem a coluna paginas_texto)
function aiStatus(d){
  if(d.mime!=="application/pdf"||d.paginas_texto===undefined)return "";
  if(d.paginas_texto===null)return '<span class="lib-ai">Ainda não está na Consulta clínica. <button class="linkish" data-lib="prep" data-id="'+d.id+'"'+(L.busy?" disabled":"")+'>Preparar</button></span>';
  if(d.paginas_texto===0)return '<span class="lib-ai warn">Sem texto que a IA consiga ler (PDF digitalizado como imagem).</span>';
  return '<span class="lib-ai ok">Na Consulta clínica · '+d.paginas_texto+(d.paginas_texto===1?" página":" páginas")+' com texto</span>';
}
function setBusy(t){L.busy=t;const el=document.getElementById("lib-busy");if(el)el.textContent=t;else render();}
const cleanText=t=>t.replace(/\u0000/g,"").replace(/(\p{L})-\n(\p{Ll})/gu,"$1$2").replace(/[ \t\u00a0]+/g," ").replace(/ *\n */g,"\n").replace(/\n{3,}/g,"\n\n").trim().slice(0,20000);
// lê o texto de cada página do PDF (no navegador) e grava em library_pages; devolve quantas páginas têm texto
async function prepare(d,data){
  const lib=await loadPdfJs();
  const pdf=await lib.getDocument({data}).promise;
  const n=pdf.numPages,rows=[];
  try{
    for(let i=1;i<=n;i++){
      if(i===1||i%5===0)setBusy("Preparando “"+d.title+"” para a Consulta clínica: página "+i+" de "+n+"…");
      const pg=await pdf.getPage(i),tc=await pg.getTextContent();
      let t="";for(const it of tc.items)if(typeof it.str==="string")t+=it.str+(it.hasEOL?"\n":"");
      t=cleanText(t);if(t.length>=20)rows.push({doc_id:d.id,page:i,text:t});
      pg.cleanup();
    }
  }finally{pdf.destroy();}
  setBusy("Guardando o texto de “"+d.title+"”…");
  const del=await L.sb.from("library_pages").delete().eq("doc_id",d.id);if(del.error)throw del.error;
  for(let k=0;k<rows.length;k+=50){const {error}=await L.sb.from("library_pages").insert(rows.slice(k,k+50));if(error)throw error;}
  const {error}=await L.sb.from("library_docs").update({paginas_texto:rows.length}).eq("id",d.id);if(error)throw error;
  d.paginas_texto=rows.length;
  return rows.length;
}
async function upload(files){
  const uidv=await userId();
  if(!uidv){T.toast("Sua sessão expirou. Saia e entre de novo.");return;}
  // só aparece um aviso por vez: junta tudo num resumo no fim
  let ok=0;const tipo=[],grande=[],falhou=[],semTexto=[],naoPrep=[];
  for(const f of files){
    if(!KINDS[f.type]){tipo.push(f.name);continue;}
    if(f.size>MAX){grande.push(f.name);continue;}
    L.busy="Enviando "+f.name+"…";render();
    const path=uidv+"/"+Date.now().toString(36)+Math.random().toString(36).slice(2,8)+ext(f.name);
    try{
      const up=await L.sb.storage.from(BUCKET).upload(path,f,{contentType:f.type,upsert:false});
      if(up.error)throw up.error;
      const {data:row,error}=await L.sb.from("library_docs").insert({title:baseName(f.name),path,mime:f.type,size:f.size,...(L.hasPasta&&L.pasta?{pasta:L.pasta}:{})}).select(COLS).single();
      if(error){await L.sb.storage.from(BUCKET).remove([path]).catch(()=>{});throw error;}
      ok++;
      // o material já está salvo; se preparar o texto falhar, dá para tentar de novo pelo cartão
      if(f.type==="application/pdf"&&L.hasPages){
        try{if(!(await prepare(row,await f.arrayBuffer())))semTexto.push(f.name);}catch(_){naoPrep.push(f.name);}
      }
    }catch(_){falhou.push(f.name);}
  }
  L.busy=null;
  const msg=[ok?(ok===1?"Material enviado.":ok+" materiais enviados."):"",
    tipo.length?"Não entrou "+tipo.join(", ")+": só PDF e imagens (PowerPoint ou Canva: salve como PDF antes).":"",
    grande.length?"Passa de 50 MB: "+grande.join(", ")+" (no PDF, salve com qualidade menor).":"",
    falhou.length?"Não consegui enviar "+falhou.join(", ")+". Confira a internet e tente de novo.":"",
    semTexto.length?semTexto.join(", ")+": sem texto que a IA consiga ler (PDF digitalizado como imagem).":"",
    naoPrep.length?"Não consegui preparar "+naoPrep.join(", ")+" para a Consulta clínica; use Preparar no cartão.":""].filter(Boolean).join(" ");
  if(msg)T.toast(msg);
  await load();
  if(L.pasta)guardarVazias();
}
async function signedUrl(d,download){
  const {data,error}=await L.sb.storage.from(BUCKET).createSignedUrl(d.path,3600,download?{download:d.title+ext(d.path)}:undefined);
  if(error||!data)throw error||new Error("sem url");
  return data.signedUrl;
}

/* ---------- apresentar: tela cheia, uma página por vez ---------- */
let pdfjsReady=null;
function loadPdfJs(){
  if(window.pdfjsLib)return Promise.resolve(window.pdfjsLib);
  if(!pdfjsReady)pdfjsReady=new Promise((res,rej)=>{
    const s=document.createElement("script");s.src=PDFJS+"pdf.min.js";
    s.onload=()=>{window.pdfjsLib.GlobalWorkerOptions.workerSrc=PDFJS+"pdf.worker.min.js";res(window.pdfjsLib);};
    s.onerror=()=>{pdfjsReady=null;rej(new Error("pdfjs"));};
    document.head.appendChild(s);
  });
  return pdfjsReady;
}
const V={el:null,doc:null,page:1,pages:1,img:null,title:"",rendering:null,again:false,zoom:1};
const ZOOM_MIN=1,ZOOM_MAX=4;
function viewerShell(title){
  closeViewer();
  const el=document.createElement("div");el.id="lib-viewer";el.className="lib-viewer";el.tabIndex=-1;
  el.setAttribute("role","dialog");el.setAttribute("aria-label","Apresentação: "+title);
  el.innerHTML='<div class="lib-vbar"><b class="lib-vtitle">'+esc(title)+'</b><span id="lib-vpage" class="lib-vpage" hidden><input type="number" id="lib-vgo" class="lib-vgo" min="1" inputmode="numeric" aria-label="Ir para a página"><span id="lib-vtot"></span></span>'+
    '<button class="lib-vbtn" data-v="prev" aria-label="Página anterior">‹</button><button class="lib-vbtn" data-v="next" aria-label="Próxima página">›</button>'+
    '<span class="lib-vzoom"><button class="lib-vbtn" data-v="zout" aria-label="Diminuir o zoom" disabled>−</button><button class="lib-vbtn lib-vpct" data-v="zfit" aria-label="Voltar ao tamanho da tela" title="Voltar ao tamanho da tela">100%</button><button class="lib-vbtn" data-v="zin" aria-label="Aumentar o zoom">+</button></span>'+
    '<button class="lib-vbtn" data-v="full" aria-label="Tela cheia">⛶</button><button class="lib-vbtn" data-v="close" aria-label="Fechar">✕</button></div>'+
    '<div class="lib-stage" id="lib-stage"><p class="lib-vmsg">Abrindo…</p></div>';
  document.body.appendChild(el);document.body.classList.add("lib-open");
  V.el=el;V.doc=null;V.img=null;V.page=1;V.pages=1;V.title=title;V.zoom=1;
  el.focus();
  return el;
}
function closeViewer(){
  if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});
  if(V.el){V.el.remove();V.el=null;}
  if(V.doc){V.doc.destroy();V.doc=null;}
  document.body.classList.remove("lib-open");
}
// número da página: um campo, para digitar a página e ir direto (passar de uma em uma demora em PDF grande)
function setPageLabel(){
  const s=document.getElementById("lib-vpage");
  if(s){s.hidden=!V.doc;const i=document.getElementById("lib-vgo");
    if(V.doc&&i){i.max=V.pages;if(document.activeElement!==i)i.value=V.page;i.style.width=(String(V.pages).length+2.2)+"ch";document.getElementById("lib-vtot").textContent=" / "+V.pages;}}
  if(V.el){const pv=V.el.querySelector('[data-v="prev"]'),nx=V.el.querySelector('[data-v="next"]');
    pv.disabled=!V.doc||V.page<=1;nx.disabled=!V.doc||V.page>=V.pages;pv.hidden=nx.hidden=!V.doc;}
}
function irPara(n){if(!V.doc)return;const p=Math.max(1,Math.min(V.pages,Math.round(Number(n))||V.page));if(p!==V.page){V.page=p;V.zoom=1;setZoomLabel();setPageLabel();renderPage();}else setPageLabel();}
/* zoom: 100% = a página inteira na tela. Ampliado, a área rola (arrastar com o mouse ou o dedo) e clicar não passa a página. */
function setZoomLabel(){
  if(!V.el)return;const z=V.el.querySelector(".lib-vpct");if(z)z.textContent=Math.round(V.zoom*100)+"%";
  V.el.querySelector('[data-v="zout"]').disabled=V.zoom<=ZOOM_MIN;V.el.querySelector('[data-v="zin"]').disabled=V.zoom>=ZOOM_MAX;
  const st=document.getElementById("lib-stage");if(st)st.classList.toggle("zoom",V.zoom>1);
}
function zoomPara(z,cx,cy){
  z=Math.max(ZOOM_MIN,Math.min(ZOOM_MAX,Math.round(z*100)/100));if(z===V.zoom||!V.el)return Promise.resolve();
  const st=document.getElementById("lib-stage"),r=st.getBoundingClientRect();
  // mantém o ponto sob o mouse/dedo (ou o centro) no mesmo lugar depois do zoom
  const px=(cx==null?r.width/2:cx-r.left),py=(cy==null?r.height/2:cy-r.top);
  const fx=(st.scrollLeft+px)/Math.max(1,st.scrollWidth),fy=(st.scrollTop+py)/Math.max(1,st.scrollHeight);
  V.zoom=z;setZoomLabel();
  const depois=()=>{st.scrollLeft=fx*st.scrollWidth-px;st.scrollTop=fy*st.scrollHeight-py;};
  if(V.doc)return renderPage().then(depois);
  aplicarZoomImg();depois();return Promise.resolve();
}
function aplicarZoomImg(){
  const img=V.el&&V.el.querySelector(".lib-img");if(!img)return;
  const st=document.getElementById("lib-stage");
  if(V.zoom<=1){img.style.width="";img.style.height="";img.style.maxWidth="";img.style.maxHeight="";return;}
  const w=img.naturalWidth||1,h=img.naturalHeight||1,fit=Math.min((st.clientWidth-16)/w,(st.clientHeight-16)/h);
  img.style.maxWidth="none";img.style.maxHeight="none";img.style.width=Math.round(w*fit*V.zoom)+"px";img.style.height=Math.round(h*fit*V.zoom)+"px";
}
async function renderPage(){
  if(!V.doc||!V.el)return;
  if(V.rendering){V.again=true;return;}
  const stage=document.getElementById("lib-stage");
  V.rendering=(async()=>{
    const page=await V.doc.getPage(V.page);
    const base=page.getViewport({scale:1}),w=(stage.clientWidth||window.innerWidth)-16,h=(stage.clientHeight||window.innerHeight)-16;
    const scale=Math.min(w/base.width,h/base.height)*V.zoom,dpr=Math.min(window.devicePixelRatio||1,V.zoom>2?1.5:3);
    const vp=page.getViewport({scale:scale*dpr});
    const c=document.createElement("canvas");c.width=Math.floor(vp.width);c.height=Math.floor(vp.height);
    c.style.width=Math.floor(vp.width/dpr)+"px";c.style.height=Math.floor(vp.height/dpr)+"px";c.className="lib-canvas";
    await page.render({canvasContext:c.getContext("2d"),viewport:vp}).promise;
    if(V.el){stage.innerHTML="";stage.appendChild(c);}
  })();
  try{await V.rendering;}catch(_){}
  V.rendering=null;setPageLabel();
  if(V.again){V.again=false;renderPage();}
}
function go(n){if(!V.doc)return;irPara(V.page+n);}
async function show(d,start){
  viewerShell(d.title);
  const stage=document.getElementById("lib-stage");
  try{
    const url=await signedUrl(d,false);
    if(!V.el)return;
    if(d.mime==="application/pdf"){
      const lib=await loadPdfJs();
      V.doc=await lib.getDocument(url).promise;
      if(!V.el){V.doc.destroy();V.doc=null;return;}
      V.pages=V.doc.numPages;V.page=Math.min(Math.max(1,start||1),V.pages);setPageLabel();await renderPage();
    }else{
      stage.innerHTML='<img class="lib-img" alt="'+esc(d.title)+'" src="'+esc(url)+'" draggable="false">';setPageLabel();setZoomLabel();
    }
  }catch(_){
    if(stage&&V.el)stage.innerHTML='<p class="lib-vmsg">Não consegui abrir este material. Confira a internet e tente de novo.</p>';
  }
}

document.addEventListener("click",async e=>{
  const v=e.target.closest("[data-v]");
  if(v&&V.el){
    const a=v.dataset.v;
    if(a==="close")closeViewer();else if(a==="prev")go(-1);else if(a==="next")go(1);
    else if(a==="zin")zoomPara(V.zoom*1.25);else if(a==="zout")zoomPara(V.zoom/1.25);else if(a==="zfit")zoomPara(1);
    else if(a==="full"){if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});else V.el.requestFullscreen&&V.el.requestFullscreen().catch(()=>{});}
    return;
  }
  // clicar nas laterais do slide também passa a página
  const st=e.target.closest("#lib-stage");
  if(st&&V.el&&(V.zoom>1||arrastou)){arrastou=false;return;}
  if(st&&V.doc){const r=st.getBoundingClientRect();go(e.clientX<r.left+r.width/3?-1:e.clientX>r.right-r.width/3?1:0);return;}
  const b=e.target.closest("[data-lib]");if(!b)return;
  const pa=b.dataset.lib;
  if(pa==="pasta"){L.pasta=b.dataset.arg==="*"?null:b.dataset.arg;L.renPasta=false;L.apagarPasta=false;L.q="";render();return;}
  if(pa==="pasta-nova"){L.novaPasta=true;render();return;}
  if(pa==="pasta-cancelar"){L.novaPasta=false;L.renPasta=false;L.apagarPasta=false;render();return;}
  if(pa==="pasta-criar"){
    const n=nomePasta(document.getElementById("lib-pasta-nome").value);if(!n){T.toast("Dê um nome para a pasta.");return;}
    if(!pastas().includes(n))L.pastasVazias.push(n);
    L.novaPasta=false;L.pasta=n;render();await guardarVazias();T.toast("Pasta criada. Envie os arquivos com ela aberta, ou mude a pasta de um material pelo cartão dele.");return;
  }
  if(pa==="pasta-ren"){L.renPasta=true;L.apagarPasta=false;render();return;}
  if(pa==="pasta-ren-ok"||pa==="pasta-apagar-sim"){
    const de=L.pasta,para=pa==="pasta-apagar-sim"?null:nomePasta(document.getElementById("lib-pasta-ren").value);
    if(pa==="pasta-ren-ok"&&!para){T.toast("Dê um nome para a pasta.");return;}
    if(de===para){L.renPasta=false;render();return;}
    const {error}=await L.sb.from("library_docs").update({pasta:para}).eq("pasta",de);
    if(error){T.toast("Não consegui salvar. Confira a internet e tente de novo.");return;}
    L.pastasVazias=L.pastasVazias.filter(p=>p!==de);if(para&&!L.pastasVazias.includes(para))L.pastasVazias.push(para);
    L.renPasta=false;L.apagarPasta=false;L.pasta=para;await load();await guardarVazias();
    T.toast(para?"Pasta renomeada.":"Pasta apagada. Os materiais dela continuam na biblioteca, sem pasta.");return;
  }
  if(pa==="pasta-apagar"){L.apagarPasta=true;render();return;}
  const act=b.dataset.lib,d=(L.docs||[]).find(x=>x.id===b.dataset.id);
  if(act!=="del")L.confirmDel=null;
  if(act==="retry"){L.error=false;L.docs=null;render();load();return;}
  if(!d&&act!=="rename-no")return;
  if(act==="show"){show(d);return;}
  if(act==="prep"){
    if(L.busy)return;
    try{
      setBusy("Baixando “"+d.title+"”…");
      const res=await fetch(await signedUrl(d,false));if(!res.ok)throw new Error("download");
      const n=await prepare(d,await res.arrayBuffer());
      T.toast(n?"Pronto: “"+d.title+"” já entra na Consulta clínica.":"Este PDF não tem texto que a IA consiga ler (digitalizado como imagem).");
    }catch(_){T.toast("Não consegui preparar agora. Confira a internet e tente de novo.");}
    L.busy=null;render();return;
  }
  if(act==="download"){
    try{const url=await signedUrl(d,true);const a=document.createElement("a");a.href=url;a.rel="noopener";document.body.appendChild(a);a.click();a.remove();}
    catch(_){T.toast("Não consegui baixar agora. Confira a internet.");}
    return;
  }
  if(act==="rename"){L.renaming=d.id;render();return;}
  if(act==="rename-no"){L.renaming=null;render();return;}
  if(act==="rename-ok"){
    const t=(document.getElementById("lib-rename").value||"").trim().slice(0,120);if(!t){T.toast("Escreva um nome.");return;}
    const {error}=await L.sb.from("library_docs").update({title:t}).eq("id",d.id);
    if(error){T.toast("Não consegui renomear. Confira a internet.");return;}
    d.title=t;L.renaming=null;render();return;
  }
  if(act==="del"){
    if(L.confirmDel!==d.id){L.confirmDel=d.id;render();return;}
    L.confirmDel=null;
    try{
      const rm=await L.sb.storage.from(BUCKET).remove([d.path]);if(rm.error)throw rm.error;
      const {error}=await L.sb.from("library_docs").delete().eq("id",d.id);if(error)throw error;
      L.docs=L.docs.filter(x=>x.id!==d.id);T.toast("Material apagado.");
    }catch(_){T.toast("Não consegui apagar. Confira a internet.");}
    render();return;
  }
});
document.addEventListener("change",e=>{if(e.target.id==="lib-file"&&e.target.files.length){const fs=[...e.target.files];e.target.value="";upload(fs);}});
document.addEventListener("input",e=>{if(e.target.id==="lib-q"){L.q=e.target.value;const pos=e.target.selectionStart;render();const q=document.getElementById("lib-q");if(q){q.focus();q.setSelectionRange(pos,pos);}}});
document.addEventListener("keydown",e=>{
  if(e.target.id==="lib-rename"){if(e.key==="Enter"){e.preventDefault();document.querySelector('[data-lib="rename-ok"]').click();}else if(e.key==="Escape"){L.renaming=null;render();}return;}
  if(!V.el)return;
  if(e.target.id==="lib-vgo"){if(e.key==="Enter"){e.preventDefault();irPara(e.target.value);e.target.blur();}else if(e.key==="Escape"){e.target.value=V.page;e.target.blur();}return;}
  if(e.key==="Escape"&&!document.fullscreenElement){closeViewer();return;}
  if(e.key==="+"||e.key==="="){e.preventDefault();zoomPara(V.zoom*1.25);return;}
  if(e.key==="-"){e.preventDefault();zoomPara(V.zoom/1.25);return;}
  if(e.key==="0"){e.preventDefault();zoomPara(1);return;}
  if(V.zoom>1&&["ArrowRight","ArrowLeft"," "].includes(e.key))return; // ampliado, as setas rolam a página
  if(["ArrowRight","PageDown"," "].includes(e.key)){e.preventDefault();go(1);}
  else if(["ArrowLeft","PageUp"].includes(e.key)){e.preventDefault();go(-1);}
});
// deslizar no celular/tablet
// (ampliado, deslizar rola a página em vez de trocar; dois dedos = zoom)
let tx=null,pinca=null;
const dist=t=>Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY);
document.addEventListener("touchstart",e=>{
  if(!V.el||!e.target.closest("#lib-stage"))return;
  if(e.touches.length===2){tx=null;pinca={d:dist(e.touches),z:V.zoom,x:(e.touches[0].clientX+e.touches[1].clientX)/2,y:(e.touches[0].clientY+e.touches[1].clientY)/2};return;}
  tx=V.zoom>1?null:e.touches[0].clientX;
},{passive:true});
document.addEventListener("touchmove",e=>{
  if(!pinca||!V.el||e.touches.length!==2)return;e.preventDefault();
  const z=pinca.z*dist(e.touches)/pinca.d,img=V.el.querySelector(".lib-stage canvas,.lib-stage img");
  if(img)img.style.transform="scale("+(Math.max(ZOOM_MIN,Math.min(ZOOM_MAX,z))/V.zoom)+")";pinca.ult=z;
},{passive:false});
document.addEventListener("touchend",e=>{
  if(pinca&&V.el){const z=pinca.ult,p=pinca;pinca=null;const img=V.el.querySelector(".lib-stage canvas,.lib-stage img");if(img)img.style.transform="";if(z)zoomPara(z,p.x,p.y);return;}
  if(tx==null||!V.el)return;const dx=e.changedTouches[0].clientX-tx;tx=null;if(Math.abs(dx)>50)go(dx<0?1:-1);
},{passive:true});
// Ctrl + roda do mouse (ou pinça no touchpad) = zoom
document.addEventListener("wheel",e=>{if(!V.el||!e.ctrlKey||!e.target.closest("#lib-stage"))return;e.preventDefault();zoomPara(V.zoom*(e.deltaY<0?1.15:1/1.15),e.clientX,e.clientY);},{passive:false});
// arrastar com o mouse quando ampliado
let arrasto=null,arrastou=false;
document.addEventListener("pointerdown",e=>{const st=e.target.closest&&e.target.closest("#lib-stage");if(!st||V.zoom<=1||e.pointerType!=="mouse")return;arrasto={x:e.clientX,y:e.clientY,l:st.scrollLeft,t:st.scrollTop,st};arrastou=false;});
document.addEventListener("pointermove",e=>{if(!arrasto)return;const dx=e.clientX-arrasto.x,dy=e.clientY-arrasto.y;if(Math.abs(dx)+Math.abs(dy)>4)arrastou=true;arrasto.st.scrollLeft=arrasto.l-dx;arrasto.st.scrollTop=arrasto.t-dy;});
document.addEventListener("pointerup",()=>{arrasto=null;});
document.addEventListener("change",e=>{if(e.target.id==="lib-vgo")irPara(e.target.value);});
window.addEventListener("resize",()=>{if(V.doc)renderPage();else aplicarZoomImg();});
document.addEventListener("fullscreenchange",()=>{if(V.doc)setTimeout(renderPage,100);});

window.TrilhaLibrary={
  html,loadPdfJs,
  mount(ctx){L.sb=ctx.sb;render();load();},
  // abre um material na página citada pela Consulta clínica
  async open(sb,id,page){
    L.sb=sb;
    let d=(L.docs||[]).find(x=>x.id===id);
    if(!d){const {data}=await sb.from("library_docs").select(COLS).eq("id",id).single();d=data;}
    if(!d){T.toast("Este material não está mais na Biblioteca.");return;}
    show(d,page);
  },
  close:closeViewer,
  _test:{V,L}
};
})();
