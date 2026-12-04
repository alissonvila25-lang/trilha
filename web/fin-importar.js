/* Financeiro > Importar planilha: traz lançamentos de meses anteriores de QUALQUER planilha (Excel, LibreOffice ou CSV).
   Cada psicóloga tem o seu modelo, então nada é fixo: ela diz qual coluna é a data, o valor recebido, a despesa e a paciente
   (o painel já sugere pelos títulos), confere uma prévia e importa. Nomes viram a paciente cadastrada quando batem
   (T.casaNome; os que não batem ela liga à mão ou ficam como descrição). O que já estiver lançado (mesma data, valor e paciente)
   não entra de novo. Planilha com uma aba por mês: escolhe as abas, e o mês/ano do nome da aba completa a data quando falta. */
(function(){
"use strict";
const T=window.Trilha,esc=T.esc;
const I={sb:null,todas:[],depois:null,etapa:"inicio",arquivo:"",abas:[],sel:new Set(),cols:[],map:{},
  ano:new Date().getFullYear(),pagoPadrao:true,manual:{},previa:null,busy:false,ultimos:[],lendo:false,aviso:""};
const avisar=t=>{I.aviso=t;pintar();T.toast(t);const el=document.getElementById("fimp-aviso");if(el)el.scrollIntoView({block:"nearest",behavior:"smooth"});};
const CAMPOS=[["data","Data",true],["receita","Valor recebido (receita)",false],["despesa","Valor de despesa",false],["nome","Paciente ou descrição",false],["situacao","Situação do pagamento",false]];
const MESES=["jan","fev","mar","abr","mai","jun","jul","ago","set","out","nov","dez"];
const norm=T.normNome;
const letra=i=>{let s="";i++;while(i>0){const m=(i-1)%26;s=String.fromCharCode(65+m)+s;i=Math.floor((i-1)/26);}return s;};

/* ---------- ler a planilha ---------- */
async function ler(f){
  const XLSX=await window.TrilhaImport.loadXLSX();
  const buf=await f.arrayBuffer();
  const wb=/\.csv$/i.test(f.name)?XLSX.read(new TextDecoder(detectaCsv(buf)).decode(buf),{type:"string",raw:true}):XLSX.read(buf,{type:"array"});
  I.abas=wb.SheetNames.map(nome=>{
    const ws=wb.Sheets[nome];
    const raw=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:null,blankrows:false});
    const txt=XLSX.utils.sheet_to_json(ws,{header:1,raw:false,defval:"",blankrows:false});
    const h=linhaCabecalho(raw);
    const nomes=(raw[h]||[]).map((c,i)=>String(c==null?"":c).trim()||"Coluna "+letra(i));
    return {nome,raw,txt,h,nomes,linhas:Math.max(0,raw.length-h-1)};
  }).filter(a=>a.linhas>0);
  I.ssf=XLSX.SSF;
}
// CSV salvo pelo Excel no Brasil costuma vir em windows-1252: se não for UTF-8 válido, lê assim
function detectaCsv(buf){try{new TextDecoder("utf-8",{fatal:true}).decode(buf);return "utf-8";}catch(_){return "windows-1252";}}
// o cabeçalho: a primeira linha (das 15 primeiras) com 2+ textos e, logo abaixo, algum número ou data
function linhaCabecalho(rows){
  for(let i=0;i<Math.min(15,rows.length);i++){
    const r=rows[i]||[],textos=r.filter(c=>typeof c==="string"&&c.trim()&&!/^[\d.,\/\-R$\s]+$/.test(c)).length;
    const prox=rows[i+1]||[];
    if(textos>=2&&prox.some(c=>typeof c==="number"||(typeof c==="string"&&/\d/.test(c))))return i;
  }
  return 0;
}
function montarColunas(){
  const vistos=new Map();
  I.abas.filter(a=>I.sel.has(a.nome)).forEach(a=>a.nomes.forEach((n,i)=>{
    const k=norm(n)||"col"+i;if(!vistos.has(k))vistos.set(k,{k,nome:n,ex:[]});
    const c=vistos.get(k);
    for(let r=a.h+1;r<a.txt.length&&c.ex.length<3;r++){const v=String((a.txt[r]||[])[i]||"").trim();if(v&&!c.ex.includes(v))c.ex.push(v);}
  }));
  I.cols=[...vistos.values()];
  // sugestão pelos títulos
  const acha=re=>{const c=I.cols.find(x=>re.test(norm(x.nome)));return c?c.k:"";};
  I.map={
    data:acha(/^(data|dia|date|dt)\b|\bdata\b/),
    despesa:acha(/despesa|saida|gasto|custo/),
    nome:acha(/paciente|cliente|nome|descri|historico|referente/),
    situacao:acha(/situac|status|\bpago\b|recebeu|quitad/)
  };
  I.map.receita=I.cols.filter(c=>c.k!==I.map.despesa).map(c=>c.k).find(k=>/valor|recebid|entrada|receita|total|r\b/.test(norm(I.cols.find(c=>c.k===k).nome)))||"";
}

/* ---------- interpretar ---------- */
function lerValor(v){
  if(typeof v==="number")return isFinite(v)?v:null;
  let t=String(v==null?"":v).replace(/[R$\s]/g,"");if(!t)return null;
  let neg=false;if(/^\(.*\)$/.test(t)){neg=true;t=t.slice(1,-1);}
  if(t.startsWith("-")){neg=true;t=t.slice(1);}
  if(t.includes(","))t=t.replace(/\./g,"").replace(",",".");
  else if(/^\d{1,3}(\.\d{3})+$/.test(t))t=t.replace(/\./g,"");
  if(!/^\d+(\.\d+)?$/.test(t))return null;
  const n=Math.round(Number(t)*100)/100;return neg?-n:n;
}
const dois=n=>String(n).padStart(2,"0");
function mesDaAba(nome){
  const t=norm(nome),i=MESES.findIndex(m=>new RegExp("(^| )"+m).test(t));
  const a=(t.match(/(?:^| )(20\d\d)(?: |$)/)||[])[1];
  const n=i<0?(t.match(/(?:^| )(0?[1-9]|1[0-2])(?: |$)/)||[])[1]:null;
  return {mes:i>=0?i+1:n?Number(n):null,ano:a?Number(a):null};
}
function lerData(v,aba){
  const ctx=mesDaAba(aba),anoP=ctx.ano||I.ano;
  const ok=(y,m,d)=>{if(y<100)y+=2000;const dt=new Date(y,m-1,d);return dt.getFullYear()===y&&dt.getMonth()===m-1&&dt.getDate()===d&&y>=2000&&y<=2100?y+"-"+dois(m)+"-"+dois(d):null;};
  if(typeof v==="number"){
    if(v>=20000&&v<=80000&&I.ssf){const p=I.ssf.parse_date_code(v);return p?ok(p.y,p.m,p.d):null;}
    if(v>=1&&v<=31&&ctx.mes)return ok(anoP,ctx.mes,Math.floor(v)); // só o dia, numa aba do mês
    return null;
  }
  let t=String(v==null?"":v).trim();if(!t)return null;
  // "05/03/2025 14:00", "2025-03-05T14:00", "seg, 05/03/2025": tira a hora e o dia da semana
  t=t.replace(/[ T]\d{1,2}[:h]\d{2}(:\d{2})?.*$/i,"").replace(/^[a-zà-ú]{3,}\.?,?\s+(?=\d)/i,"").trim();
  let m=t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);if(m)return ok(+m[1],+m[2],+m[3]);
  // "5 de março de 2025", "05 mar 2025", "05/mar/25", "5-mar"
  m=norm(t).match(/^(\d{1,2}) (?:de )?([a-z]{3})[a-z]* ?(?:de )?(\d{2,4})?$/);
  if(m&&MESES.includes(m[2]))return ok(m[3]?+m[3]:anoP,MESES.indexOf(m[2])+1,+m[1]);
  m=t.match(/^(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?$/);if(m)return ok(m[3]?+m[3]:anoP,+m[2],+m[1]);
  m=t.match(/^(\d{1,2})$/);if(m&&ctx.mes)return ok(anoP,ctx.mes,+m[1]);
  return null;
}
const naoPago=v=>/\b(nao|pendente|aberto|a receber|devendo|falta)\b/.test(norm(v));
function interpretar(){
  const itens=[],ign={total:0,sem:0,semData:0,semValor:0,exData:[],exValor:[]};
  I.abas.filter(a=>I.sel.has(a.nome)).forEach(a=>{
    const idx=k=>a.nomes.findIndex((n,i)=>(norm(n)||"col"+i)===k);
    const ci={};CAMPOS.forEach(([c])=>{ci[c]=I.map[c]?idx(I.map[c]):-1;});
    const ctx=mesDaAba(a.nome);
    for(let r=a.h+1;r<a.raw.length;r++){
      const row=a.raw[r]||[],txt=a.txt[r]||[];
      if(txt.some(c=>/^(total|soma|saldo|subtotal)\b/.test(norm(c)))){ign.total++;continue;}
      const cel=c=>ci[c]>=0?row[ci[c]]:null,tx=c=>ci[c]>=0?String(txt[ci[c]]||"").trim():"";
      let data=ci.data>=0?lerData(cel("data"),a.nome):null;
      if(!data&&ci.data<0&&ctx.mes)data=(ctx.ano||I.ano)+"-"+dois(ctx.mes)+"-01";
      const rec=ci.receita>=0?lerValor(cel("receita")):null,desp=ci.despesa>=0&&ci.despesa!==ci.receita?lerValor(cel("despesa")):null;
      const nome=tx("nome").slice(0,200);
      const pago=ci.situacao>=0?(tx("situacao")?!naoPago(tx("situacao")):I.pagoPadrao):I.pagoPadrao;
      let achou=false;
      if(data&&rec){const v=Math.abs(rec);if(v>0){achou=true;itens.push({despesa:rec<0&&(ci.despesa<0||ci.despesa===ci.receita),data,valor:v,nome,pago,aba:a.nome});}}
      if(data&&desp){const v=Math.abs(desp);if(v>0){achou=true;itens.push({despesa:true,data,valor:v,nome,pago:true,aba:a.nome});}}
      if(!achou&&row.some(c=>c!=null&&String(c).trim())){
        ign.sem++;
        const td=ci.data>=0?tx("data"):"",tv=ci.receita>=0?tx("receita"):ci.despesa>=0?tx("despesa"):"";
        if(!data&&td){ign.semData++;if(ign.exData.length<3&&!ign.exData.includes(td))ign.exData.push(td.slice(0,30));}
        else if(data&&tv&&rec==null&&desp==null){ign.semValor++;if(ign.exValor.length<3&&!ign.exValor.includes(tv))ign.exValor.push(tv.slice(0,30));}
      }
    }
  });
  // paciente de cada receita: pelo nome (ou a ligação que ela fez à mão)
  itens.forEach(x=>{if(x.despesa)return;const k=norm(x.nome);x.pid=k&&Object.prototype.hasOwnProperty.call(I.manual,k)?I.manual[k]:T.casaNome(x.nome,I.todas);});
  return {itens,ign};
}
async function conferir(){
  const {itens,ign}=interpretar();
  let ja=0,novos=itens;
  if(itens.length){
    const datas=itens.map(x=>x.data).sort(),de=datas[0],ate=datas[datas.length-1];
    const {data,error}=await I.sb.from("fin_lancamentos").select("data,valor,tipo,patient_id").gte("data",de).lte("data",ate);
    if(error)throw error;
    const cont={},chave=(d,v,desp,pid)=>d+"|"+Number(v).toFixed(2)+"|"+(desp?"d":"r")+"|"+(pid||"");
    (data||[]).forEach(r=>{const k=chave(r.data,r.valor,r.tipo==="despesa",r.patient_id);cont[k]=(cont[k]||0)+1;});
    novos=itens.filter(x=>{const k=chave(x.data,x.valor,x.despesa,x.despesa?null:x.pid);if(cont[k]){cont[k]--;ja++;return false;}return true;});
  }
  I.previa={itens:novos,ign,ja};
}

/* ---------- tela ---------- */
const brl=n=>Number(n||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const ddmmaa=k=>k.slice(8,10)+"/"+k.slice(5,7)+"/"+k.slice(2,4);
const nomePac=id=>{const p=I.todas.find(x=>x.id===id);return p?p.name:"";};
function html(){
  const topo='<p class="hint">Traga os lançamentos de meses anteriores de uma planilha sua, em qualquer modelo (Excel, LibreOffice ou CSV). Você diz qual coluna é a data, o valor e a paciente, confere antes e só então importa.</p>';
  if(I.etapa==="inicio")return topo+
    '<label class="btn'+(I.lendo?" disabled":"")+'" style="cursor:pointer;align-self:flex-start">'+(I.lendo?"Lendo a planilha…":"Escolher a planilha")+'<input type="file" id="fimp-arq" accept=".xlsx,.xls,.ods,.csv" hidden'+(I.lendo?" disabled":"")+'></label>'+
    (I.ultimos.length?'<p class="hint">Última importação: '+I.ultimos.length+' lançamentos. <button class="linkish" data-fimp="desfazer">Desfazer a última importação</button></p>':'');
  if(I.etapa==="colunas"){
    const opc=(c,obrig)=>'<option value="">'+(obrig?"Escolha…":"(nenhuma)")+'</option>'+I.cols.map(x=>'<option value="'+esc(x.k)+'"'+(I.map[c]===x.k?" selected":"")+'>'+esc(x.nome)+(x.ex.length?' — ex.: '+esc(x.ex.slice(0,2).join(" · ")).slice(0,60):'')+'</option>').join("");
    return topo+'<div class="fin-form"><h4>'+esc(I.arquivo)+'</h4>'+
      (I.abas.length>1?'<span class="eyebrow">Abas para importar</span><div class="fimp-abas">'+I.abas.map(a=>'<label><input type="checkbox" data-fimp-aba="'+esc(a.nome)+'"'+(I.sel.has(a.nome)?" checked":"")+'> '+esc(a.nome)+' <span class="muted">('+a.linhas+')</span></label>').join("")+'</div>':'')+
      '<span class="eyebrow">O que é cada coluna</span><div class="fin-campos">'+CAMPOS.map(([c,l,ob])=>'<label>'+l+'<select data-fimp-col="'+c+'">'+opc(c,ob&&c!=="data")+'</select></label>').join("")+'</div>'+
      '<p class="hint">Sem coluna de data, vale o mês do nome da aba (ex.: "Março 2025"), no dia 1. Valor negativo na coluna de receita conta como despesa. Sem coluna de situação, tudo entra como '+(I.pagoPadrao?"já recebido":"a receber")+'.</p>'+
      '<div class="fin-campos"><label>Ano, quando a data não tiver<input type="number" id="fimp-ano" min="2000" max="2100" value="'+I.ano+'"></label>'+
      '<label class="fimp-check"><input type="checkbox" id="fimp-pago"'+(I.pagoPadrao?" checked":"")+'> Receitas já recebidas</label></div>'+
      (I.aviso?'<p class="fimp-aviso" id="fimp-aviso" role="alert">'+esc(I.aviso)+'</p>':'')+
      '<div class="btns"><button class="btn" data-fimp="conferir"'+(I.busy?" disabled":"")+'>'+(I.busy?"Conferindo…":"Conferir")+'</button><button class="btn ghost" data-fimp="cancelar">Cancelar</button></div></div>';
  }
  const pv=I.previa,its=pv.itens,rec=its.filter(x=>!x.despesa),desp=its.filter(x=>x.despesa);
  const semPac={};rec.filter(x=>!x.pid&&x.nome).forEach(x=>{const k=norm(x.nome);(semPac[k]=semPac[k]||{nome:x.nome,n:0}).n++;});
  const sp=Object.entries(semPac).sort((a,b)=>b[1].n-a[1].n).slice(0,40);
  const datas=its.map(x=>x.data).sort();
  return topo+'<div class="fin-form"><h4>Conferir antes de importar</h4>'+
    (its.length?'<p><b>'+rec.length+'</b> receita'+(rec.length===1?'':'s')+' ('+brl(rec.reduce((a,x)=>a+x.valor,0))+') e <b>'+desp.length+'</b> despesa'+(desp.length===1?'':'s')+' ('+brl(desp.reduce((a,x)=>a+x.valor,0))+'), de '+ddmmaa(datas[0])+' a '+ddmmaa(datas[datas.length-1])+'.</p>'
      :'<p class="fimp-aviso" role="alert"><b>Nada para importar.</b> Confira se as colunas de data e de valor estão certas (Voltar às colunas).'+
        (pv.ign.exData.length?' Não entendi datas como '+pv.ign.exData.map(x=>'“'+esc(x)+'”').join(", ")+': use dia/mês/ano, como 05/03/2025.':'')+
        (pv.ign.exValor.length?' Não entendi valores como '+pv.ign.exValor.map(x=>'“'+esc(x)+'”').join(", ")+': use só o número, como 150,00.':'')+'</p>')+
    '<p class="hint">'+[pv.ja?pv.ja+' já estava'+(pv.ja>1?'m':'')+' lançado'+(pv.ja>1?'s':'')+' (mesma data, valor e paciente) e não entra'+(pv.ja>1?'m':'')+' de novo':'',
      pv.ign.total?pv.ign.total+' linha'+(pv.ign.total>1?'s':'')+' de total ignorada'+(pv.ign.total>1?'s':''):'',
      pv.ign.sem?pv.ign.sem+' linha'+(pv.ign.sem>1?'s':'')+' sem data ou sem valor ignorada'+(pv.ign.sem>1?'s':'')+(its.length&&pv.ign.exData.length?' (datas como '+pv.ign.exData.map(x=>'“'+esc(x)+'”').join(", ")+')':''):''].filter(Boolean).join(" · ")+'</p>'+
    (sp.length?'<span class="eyebrow">Nomes que não reconheci</span><p class="hint">Ligue à paciente certa, ou deixe como descrição (a receita entra sem paciente).</p><ul class="fimp-nomes">'+sp.map(([k,x])=>
      '<li><span data-pv>'+esc(x.nome)+'</span> <span class="muted">('+x.n+')</span><select data-fimp-liga="'+esc(k)+'"><option value="">Deixar como descrição</option>'+
      I.todas.map(p=>'<option value="'+esc(p.id)+'" data-pv>'+esc(p.name)+'</option>').join("")+'</select></li>').join("")+'</ul>':'')+
    (its.length?'<div class="fimp-previa"><table><thead><tr><th>Data</th><th>Tipo</th><th>Paciente / descrição</th><th>Valor</th><th>Situação</th></tr></thead><tbody>'+its.slice(0,25).map(x=>
      '<tr><td>'+ddmmaa(x.data)+'</td><td>'+(x.despesa?"Despesa":"Receita")+'</td><td data-pv>'+esc(x.pid?nomePac(x.pid):x.nome||"—")+'</td><td>'+brl(x.valor)+'</td><td>'+(x.despesa?"":x.pago?"Recebido":"A receber")+'</td></tr>').join("")+
      '</tbody></table>'+(its.length>25?'<p class="hint">Mostrando 25 de '+its.length+'.</p>':'')+'</div>':'')+
    '<div class="btns">'+(its.length?'<button class="btn" data-fimp="importar"'+(I.busy?" disabled":"")+'>'+(I.busy?"Importando…":"Importar "+its.length+" lançamento"+(its.length>1?"s":""))+'</button>':'')+
      '<button class="btn ghost" data-fimp="voltar">Voltar às colunas</button><button class="btn ghost" data-fimp="cancelar">Cancelar</button></div></div>';
}
function pintar(){const el=document.getElementById("fimp-root");if(el)el.innerHTML=html();}

/* ---------- ações ---------- */
async function importar(){
  const its=I.previa.itens,linhas=its.map(x=>x.despesa
    ?{tipo:"despesa",data:x.data,valor:x.valor,descricao:(x.nome||"Despesa").slice(0,200)}
    :{tipo:"sessao",data:x.data,valor:x.valor,patient_id:x.pid||null,pago_em:x.pago?x.data:null,descricao:x.pid?"":x.nome.slice(0,200)});
  const ids=[];let erro=null;
  for(let i=0;i<linhas.length;i+=200){
    const {data,error}=await I.sb.from("fin_lancamentos").insert(linhas.slice(i,i+200)).select("id");
    if(error){erro=error;break;}
    (data||[]).forEach(r=>ids.push(r.id));
  }
  I.ultimos=ids;
  return {ids,erro};
}
document.addEventListener("click",async e=>{
  const b=e.target.closest("[data-fimp]");if(!b||I.busy)return;
  const act=b.dataset.fimp;
  if(act==="cancelar"){I.etapa="inicio";I.previa=null;I.abas=[];I.aviso="";pintar();return;}
  if(act==="voltar"){I.etapa="colunas";pintar();return;}
  if(act==="conferir"){
    if(!I.sel.size){avisar("Escolha pelo menos uma aba para importar.");return;}
    if(!I.map.data&&!I.abas.some(a=>I.sel.has(a.nome)&&mesDaAba(a.nome).mes)){avisar("Falta dizer qual coluna é a Data (não reconheci pelo título). Escolha em “Data”, logo acima.");return;}
    if(!I.map.receita&&!I.map.despesa){avisar("Falta dizer qual coluna tem o valor: escolha em “Valor recebido (receita)” ou em “Valor de despesa”, logo acima.");return;}
    I.aviso="";I.busy=true;pintar();
    let falhou=false;try{await conferir();I.etapa="conferir";}catch(_){falhou=true;}
    I.busy=false;pintar();
    if(falhou)avisar("Não consegui comparar com o que já está lançado. Confira a internet e aperte Conferir de novo.");
    return;
  }
  if(act==="importar"){
    I.busy=true;pintar();
    const {ids,erro}=await importar();
    I.busy=false;
    if(erro&&!ids.length){T.toast("Não consegui importar. Confira a internet e tente de novo.");pintar();return;}
    const datas=I.previa.itens.map(x=>x.data).sort(),de=datas[0],ate=datas[datas.length-1],mmaa=k=>k.slice(5,7)+"/"+k.slice(0,4);
    I.etapa="inicio";I.previa=null;I.abas=[];I.aviso="";pintar();
    T.toast(erro?"Importei "+ids.length+" lançamentos e parei por um erro. Confira e importe o resto de novo (o que já entrou não duplica).":ids.length+" lançamentos importados, de "+mmaa(de)+" a "+mmaa(ate)+". Abrindo a Análise do ano de "+ate.slice(0,4)+".");
    if(I.depois)I.depois({de,ate});
    return;
  }
  if(act==="desfazer"){
    if(!I.ultimos.length)return;
    I.busy=true;pintar();let erro=null;
    for(let i=0;i<I.ultimos.length&&!erro;i+=100){const {error}=await I.sb.from("fin_lancamentos").delete().in("id",I.ultimos.slice(i,i+100));erro=error;}
    I.busy=false;
    if(erro){T.toast("Não consegui desfazer tudo. Confira a internet e tente de novo.");pintar();return;}
    T.toast("Importação desfeita: "+I.ultimos.length+" lançamentos apagados.");I.ultimos=[];pintar();if(I.depois)I.depois();
  }
});
document.addEventListener("change",async e=>{
  const t=e.target;
  if(t.id==="fimp-arq"){
    const f=t.files&&t.files[0];t.value="";if(!f)return;
    I.lendo=true;pintar();
    try{await ler(f);}catch(_){I.lendo=false;pintar();T.toast("Não consegui ler esse arquivo. Salve como .xlsx ou .csv e tente de novo.");return;}
    I.lendo=false;I.arquivo=f.name;I.manual={};
    if(!I.abas.length){pintar();T.toast("Não achei linhas com dados nessa planilha.");return;}
    I.sel=new Set(I.abas.map(a=>a.nome));montarColunas();I.etapa="colunas";pintar();return;
  }
  if(t.dataset.fimpAba!=null){if(t.checked)I.sel.add(t.dataset.fimpAba);else I.sel.delete(t.dataset.fimpAba);const m={...I.map};montarColunas();Object.assign(I.map,Object.fromEntries(Object.entries(m).filter(([,v])=>I.cols.some(c=>c.k===v))));pintar();return;}
  if(t.dataset.fimpCol){I.map[t.dataset.fimpCol]=t.value;if(I.aviso){I.aviso="";const el=document.getElementById("fimp-aviso");if(el)el.remove();}return;}
  if(t.id==="fimp-ano"){const n=Number(t.value);if(n>=2000&&n<=2100)I.ano=n;return;}
  if(t.id==="fimp-pago"){I.pagoPadrao=t.checked;return;}
  if(t.dataset.fimpLiga!=null){
    I.manual[t.dataset.fimpLiga]=t.value||null;
    I.busy=true;try{await conferir();}catch(_){}I.busy=false;pintar();
  }
});

window.TrilhaFinImport={
  html(){return '<div id="fimp-root" class="fimp">'+html()+'</div>';},
  mount(ctx){I.sb=ctx.sb;I.todas=ctx.todas||[];I.depois=ctx.depois||null;},
  // para os testes
  _lerData:lerData,_lerValor:lerValor,_mesDaAba:mesDaAba,_linhaCabecalho:linhaCabecalho
};
})();
