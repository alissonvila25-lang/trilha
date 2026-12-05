/* Financeiro > Importar planilha: traz lançamentos de meses anteriores de QUALQUER planilha (Excel, LibreOffice, Numbers ou CSV).
   Cada psicóloga tem o seu modelo, então nada é fixo:
   - acha o cabeçalho (ou vive sem ele), reconhece as colunas pelo título E pelo conteúdo (datas, valores, nomes, "sim/não"),
     cada aba do seu jeito, e mostra embaixo de cada escolha o que achou ("48 datas", "só 2 de 40 parecem valores");
   - entende datas com hora ("05/03 às 14h"), por extenso, só o dia (numa aba ou num título de mês), células mescladas
     e a data escrita uma vez para várias linhas;
   - planilha em grade (pacientes nas linhas e datas ou meses nas colunas, ou o contrário): cada célula com valor vira
     uma receita; célula só com "x" usa o valor da sessão;
   - nomes só viram a paciente cadastrada quando o nome bate de verdade; o resto entra COMO ESTÁ ESCRITO (pode ser
     alguém que não é mais paciente), com a sugestão ao lado para ela ligar se quiser;
   - o que ficou de fora aparece com a aba, a linha e o motivo, e quando nada dá certo a tela diz por quê e o que fazer.
   O que já estiver lançado (mesma data, valor e paciente) não entra de novo. */
(function(){
"use strict";
const T=window.Trilha,esc=T.esc,norm=T.normNome;
const I={sb:null,todas:[],depois:null,etapa:"inicio",arquivo:"",abas:[],sel:new Set(),cols:[],map:{},nenhuma:new Set(),
  ano:new Date().getFullYear(),pagoPadrao:true,valorX:null,manual:{},previa:null,busy:false,ultimos:[],lendo:false,aviso:"",erroArq:""};
const avisar=t=>{I.aviso=t;pintar();T.toast(t);const el=document.getElementById("fimp-aviso");if(el)el.scrollIntoView({block:"nearest",behavior:"smooth"});};
const CAMPOS=[["data","Data"],["receita","Valor recebido (receita)"],["despesa","Valor de despesa"],["nome","Paciente ou descrição"],["situacao","Situação do pagamento"],["tipo","Tipo (entrada ou saída)"]];
const MESES=["jan","fev","mar","abr","mai","jun","jul","ago","set","out","nov","dez"];
const MESES_L=["janeiro","fevereiro","marco","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"];
const letra=i=>{let s="";i++;while(i>0){const m=(i-1)%26;s=String.fromCharCode(65+m)+s;i=Math.floor((i-1)/26);}return s;};
const dois=n=>String(n).padStart(2,"0");
const vazio=c=>c==null||String(c).trim()==="";
const linhaVazia=r=>!r||r.every(vazio);
const ehTotal=t=>/^(total|totais|soma|saldo|subtotal|sub total|resumo)\b/.test(norm(t));
const chaveCol=(n,i)=>norm(n)||"col"+i;
const plural=(n,s,p)=>n+" "+(n===1?s:p||s+"s");
const temProp=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);

/* ---------- datas e valores ---------- */
const mesIdx=w=>{w=String(w||"");if(w.length<3)return 0;const i=MESES_L.findIndex(m=>m.startsWith(w));return i+1;};
function mesDaAba(nome){
  const t=norm(nome),i=MESES.findIndex(m=>new RegExp("(^| )"+m).test(t));
  const a=(t.match(/(?:^| )(20\d\d)(?: |$)/)||[])[1];
  const n=i<0?(t.match(/(?:^| )(0?[1-9]|1[0-2])(?: |$)/)||[])[1]:null;
  return {mes:i>=0?i+1:n?Number(n):null,ano:a?Number(a):null};
}
// "Março", "março de 2025", "mar/25", "03/2025", "2025-03": só o mês
function lerMes(v){
  if(v==null||typeof v==="number")return null;
  const t=norm(v);if(!t)return null;
  let m=t.match(/^([a-z]+)(?: de)?(?: (\d{4}|\d{2}))?$/);
  if(m){const i=mesIdx(m[1]);if(i)return {mes:i,ano:m[2]?(m[2].length===2?2000+ +m[2]:+m[2]):null};return null;}
  m=t.match(/^(\d{1,2}) (\d{4})$/);if(m&&+m[1]>=1&&+m[1]<=12)return {mes:+m[1],ano:+m[2]};
  m=t.match(/^(\d{4}) (\d{1,2})$/);if(m&&+m[2]>=1&&+m[2]<=12)return {mes:+m[2],ano:+m[1]};
  return null;
}
const RE_ISO=/(?<!\d)(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})(?!\d)/,RE_DMA=/(?<![\d:,])(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{4}|\d{2}))?(?![\d:,])/;
// parece uma data (mesmo que não exista, como 31/02): para dizer "data que não existe" em vez de "não entendi"
const formaDeData=t=>typeof t==="string"&&(RE_ISO.test(t)||RE_DMA.test(t));
// ctx: {mes, ano} da aba ou do título de mês acima; txt: o texto como aparece (para saber se um número é data no Excel)
function lerData(v,ctx,txt){
  ctx=ctx||{};const anoP=ctx.ano||I.ano;
  const ok=(y,m,d)=>{if(y<100)y+=2000;const dt=new Date(y,m-1,d);return dt.getFullYear()===y&&dt.getMonth()===m-1&&dt.getDate()===d&&y>=2000&&y<=2100?y+"-"+dois(m)+"-"+dois(d):null;};
  if(v instanceof Date)return isNaN(v)?null:ok(v.getFullYear(),v.getMonth()+1,v.getDate());
  if(typeof v==="number"){
    if(v>=25000&&v<=73000&&I.ssf&&(txt==null||!/^[\s\dR$.,]+$/.test(txt)||formaDeData(txt))){const p=I.ssf.parse_date_code(v);return p?ok(p.y,p.m,p.d):null;}
    if(Number.isInteger(v)&&v>=1&&v<=31&&ctx.mes)return ok(anoP,ctx.mes,v); // só o dia, numa aba (ou trecho) do mês
    if(Number.isInteger(v)&&v>=1e7&&v<1e8)return lerData(String(v),ctx);
    return null;
  }
  if(typeof v!=="string")return null;
  const t=v.trim();if(!t)return null;
  let m;
  if((m=t.match(/^(\d{8})$/)))return /^(19|20)/.test(m[1])?ok(+m[1].slice(0,4),+m[1].slice(4,6),+m[1].slice(6)):ok(+m[1].slice(4),+m[1].slice(2,4),+m[1].slice(0,2));
  // "2025-03-05", "2025/03/05 14:00"
  if((m=t.match(RE_ISO)))return ok(+m[1],+m[2],+m[3]);
  // "05/03/2025", "qua, 05/03 - 14h", "05.03.25": o que vier em volta (hora, dia da semana) não atrapalha; 03/15/2025 (americano) também
  if((m=t.match(RE_DMA))){const y=m[3]?+m[3]:anoP,a=+m[1],b=+m[2];return ok(y,b,a)||(a<=12&&b>12?ok(y,a,b):null);}
  const n=norm(t);
  // "5 de março de 2025", "05 mar 2025", "5-mar", "seg 5 de março às 14h"
  if((m=n.match(/(?:^| )(\d{1,2}) (?:de )?([a-z]{3,})(?: (?:de )?(\d{4}|\d{2}))?(?= |$)/))){const i=mesIdx(m[2]);if(i)return ok(m[3]?+m[3]:anoP,i,+m[1]);}
  if((m=n.match(/^(?:dia )?(\d{1,2})$/))&&ctx.mes)return ok(anoP,ctx.mes,+m[1]);
  return null;
}
// "R$ 1.200,00", "150", "150.50", "1,200.50", "(80,00)", "150 pago", "pix 150": um número só; "2x 150" fica de fora
function lerValor(v){
  if(typeof v==="number")return isFinite(v)?Math.round(v*100)/100:null;
  if(v==null||typeof v==="boolean")return null;
  const s=String(v).trim();if(!s||/%/.test(s))return null;
  if(/\d\s*[\/:]\s*\d/.test(s)||/\d\s*h(\d|\b)/i.test(s))return null; // data ou hora
  const nums=s.match(/\d[\d.,]*/g)||[];if(nums.length!==1)return null;
  const neg=/^\s*\(.*\)\s*$/.test(s)||/^\s*[-−–]/.test(s)||/(^|\s)(R\$\s*)?[-−–]\s*\d/.test(s);
  let t=nums[0].replace(/[.,]+$/,"");
  const hasC=t.includes(","),hasP=t.includes(".");
  if(hasC&&hasP){const u=Math.max(t.lastIndexOf(","),t.lastIndexOf("."));t=t.slice(0,u).replace(/[.,]/g,"")+"."+t.slice(u+1);}
  else if(hasC){const p=t.split(",");t=p.length===2?p[0]+"."+p[1]:p.slice(1).every(x=>x.length===3)?p.join(""):"x";}
  else if(hasP){const p=t.split(".");if(p.length>2||p[1].length===3)t=p.join("");}
  if(!/^\d+(\.\d+)?$/.test(t))return null;
  const n=Math.round(Number(t)*100)/100;return neg?-n:n;
}
const SIT_NAO=/\b(nao|n|pendente|pend|aberto|em aberto|a receber|receber|devendo|deve|aguardando|atrasad[oa]|false|falso|cobrar)\b/;
const SIT_SIM=/\b(sim|s|pago|paga|pg|ok|recebid[oa]|recebi|quitad[oa]|true|verdadeiro|pix|dinheiro|especie|cartao|credito|debito|transferencia|ted|doc|boleto|deposito|x|convenio)\b/;
// situação do pagamento: "sim/não", "pago/pendente", forma de pagamento (pix = pago), a data em que pagou, caixinha marcada
function situ(v,t,ctx){
  if(typeof v==="boolean")return {pago:v};
  const s=String(t==null?(v==null?"":v):t).trim();if(!s)return {pago:null};
  if(/[✗✘❌]/.test(s))return {pago:false};
  if(/[✓✔☑]/.test(s))return {pago:true};
  const n=norm(s);
  if(SIT_NAO.test(n))return {pago:false};
  const d=lerData(v,ctx,s);if(d)return {pago:true,em:d};
  if(SIT_SIM.test(n))return {pago:true};
  if(typeof v==="number")return {pago:v>0};
  return {pago:null,desconhecido:s};
}
const TIPO_S=/\b(saida|saidas|despesa|despesas|debito|gasto|gastos|custo|custos)\b/,TIPO_E=/\b(entrada|entradas|receita|receitas|credito|recebimento|sessao|sessoes|atendimento)\b/;
const MARCA=/^(x+|ok|sim|s|p|pago|paga|v|presente|compareceu|atendid[oa]|sessao)$/,FALTA=/^(f|falta|faltou|desmarcou|desmarcad[oa]|cancel\w*|remarc\w*|ausente|nao veio|feriado)$/;

/* ---------- ler a planilha ---------- */
const EXT_OK=/\.(xlsx|xlsm|xlsb|xls|ods|csv|tsv|txt|numbers)$/i;
function erroDoTipo(nome){
  const e=((nome||"").match(/\.([a-z0-9]+)$/i)||[,""])[1].toLowerCase();
  if(EXT_OK.test(nome||""))return "";
  if(e==="pdf")return "Este arquivo é um PDF, e aqui entram planilhas (.xlsx do Excel, .ods do LibreOffice, .numbers ou .csv). Abra a planilha original e salve como .xlsx. Se ela está no Google Planilhas: Arquivo → Fazer download → Microsoft Excel (.xlsx).";
  if(e==="docx"||e==="doc")return "Este arquivo é do Word, não uma planilha. Se os lançamentos estão numa tabela do Word, copie a tabela para o Excel ou o Google Planilhas e salve como .xlsx.";
  if(/^(jpe?g|png|heic|webp|gif)$/.test(e))return "Esta é uma imagem (foto ou print). Não consigo ler valores de imagens: a importação precisa da planilha em si (.xlsx, .ods, .numbers ou .csv).";
  return "Não sei abrir arquivos ."+(e||"sem extensão")+". Aqui entram planilhas: .xlsx (Excel), .ods (LibreOffice), .numbers ou .csv. No Google Planilhas: Arquivo → Fazer download → Microsoft Excel (.xlsx).";
}
async function ler(f){
  const XLSX=await window.TrilhaImport.loadXLSX();
  const buf=await f.arrayBuffer();
  const wb=/\.(csv|tsv|txt)$/i.test(f.name)?XLSX.read(new TextDecoder(detectaCsv(buf)).decode(buf),{type:"string",raw:true}):XLSX.read(buf,{type:"array"});
  I.ssf=XLSX.SSF;
  const ocultas=new Set(((wb.Workbook||{}).Sheets||[]).filter(s=>s&&s.Hidden).map(s=>s.name));
  I.abas=wb.SheetNames.map(nome=>{
    const ws=wb.Sheets[nome];if(!ws||!ws["!ref"])return null;
    const rg=XLSX.utils.decode_range(ws["!ref"]);
    desmesclar(ws,XLSX);
    const raw=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:null,blankrows:true});
    const txt=XLSX.utils.sheet_to_json(ws,{header:1,raw:false,defval:"",blankrows:true});
    const a={nome,raw,txt,r0:rg.s.r,c0:rg.s.c,ctx:mesDaAba(nome),pf:{},oculta:ocultas.has(nome),resumo:/\b(resumo|grafico|graficos|dashboard|consolidado|instruc\w*|anual|totais)\b/.test(norm(nome))};
    a.h=linhaCabecalho(a);
    const larg=raw.reduce((m,r)=>Math.max(m,r?r.length:0),0);
    a.nomes=Array.from({length:larg},(_,i)=>{const t=a.h>=0?String((txt[a.h]||[])[i]==null?"":(txt[a.h]||[])[i]).trim():"";return t||"Coluna "+letra(i+a.c0);});
    a.linhas=raw.slice(a.h+1).filter(r=>!linhaVazia(r)).length;
    a.auto=autoColunas(a);
    a.grade=detectaGrade(a);a.usarGrade=!!a.grade;
    return a;
  }).filter(a=>a&&a.linhas>0);
}
// CSV salvo pelo Excel no Brasil costuma vir em windows-1252: se não for UTF-8 válido, lê assim
function detectaCsv(buf){try{new TextDecoder("utf-8",{fatal:true}).decode(buf);return "utf-8";}catch(_){return "windows-1252";}}
// célula mesclada em várias linhas (a data ou o nome de um dia com várias sessões): cada linha recebe o valor
function desmesclar(ws,XLSX){
  (ws["!merges"]||[]).forEach(m=>{
    if(m.e.r===m.s.r||(m.e.r-m.s.r+1)*(m.e.c-m.s.c+1)>5000)return;
    const top=ws[XLSX.utils.encode_cell(m.s)];if(!top)return;
    for(let r=m.s.r;r<=m.e.r;r++)for(let c=m.s.c;c<=m.e.c;c++){if(r===m.s.r&&c===m.s.c)continue;ws[XLSX.utils.encode_cell({r,c})]={...top};}
  });
}
// o cabeçalho: entre as 30 primeiras linhas, a que mais parece títulos (palavras como Data, Valor, Paciente) com dados logo
// abaixo; numa grade, a linha com várias datas ou meses. Sem nada disso, a planilha não tem cabeçalho (-1)
const PALAVRAS=/\b(data|dia|date|dt|valor|valores|recebid\w*|receita|entrada|saida|despesa|paciente|cliente|nome|pago|pagamento|situacao|status|descricao|historico|sessao|sessoes|atendimento|honorarios?|forma|tipo|mes)\b/;
function linhaCabecalho(a){
  const {raw,txt}=a;let best=-1,bs=0;
  for(let i=0;i<Math.min(30,raw.length);i++){
    const r=raw[i]||[];if(linhaVazia(r))continue;
    const t=txt[i]||[];
    const rot=r.filter(c=>typeof c==="string"&&/\p{L}/u.test(c)&&!lerData(c,a.ctx)).length;
    const datas=r.filter((c,k)=>!vazio(c)&&(lerData(c,a.ctx,t[k])||lerMes(c))).length;
    if(rot<2&&datas<3)continue;
    const kw=t.filter(c=>PALAVRAS.test(norm(c))).length;
    // sem palavra de título e com número ou data dentro: é a primeira linha de dados (planilha sem cabeçalho)
    if(!kw&&datas<3&&r.some((c,k)=>typeof c==="number"||lerData(c,a.ctx,t[k])))continue;
    let j=i+1;while(j<raw.length&&linhaVazia(raw[j]))j++;
    const prox=raw[j]||[];
    if(!prox.some(c=>typeof c==="number"||typeof c==="boolean"||(typeof c==="string"&&/\d|^\s*[x✓✔]\s*$/i.test(c))))continue;
    const s=kw*3+rot+(datas>=3?datas:0)-i*0.01;
    if(s>bs){bs=s;best=i;}
  }
  return best;
}
// as linhas de dados de uma aba: pula as vazias, o cabeçalho repetido e os títulos de mês ("MARÇO 2025"), que valem
// para as linhas de baixo; uma linha só com a data vale como a data das linhas de baixo
function* percorre(a){
  let ctx={...a.ctx},dataSec=null;
  // acima do cabeçalho: "MARÇO 2025" ou "Controle financeiro 2025" valem para a aba
  for(let r=0;r<a.h;r++){
    const cheias=(a.txt[r]||[]).map(t=>String(t==null?"":t).trim()).filter(Boolean);if(cheias.length!==1)continue;
    const mm=lerMes(cheias[0]);if(mm){ctx={mes:mm.mes,ano:mm.ano||ctx.ano};continue;}
    const y=(norm(cheias[0]).match(/(?:^| )(20\d\d)(?: |$)/)||[])[1];if(y&&!ctx.ano)ctx={...ctx,ano:+y};
  }
  const cab=a.h>=0?(a.txt[a.h]||[]).map(norm).join("|"):null;
  for(let r=a.h+1;r<a.raw.length;r++){
    const row=a.raw[r]||[],tx=a.txt[r]||[];
    if(linhaVazia(row))continue;
    if(cab&&tx.map(norm).join("|")===cab){yield {r,tipo:"cab"};continue;}
    const cheias=[...new Set(tx.map(t=>String(t==null?"":t).trim()).filter(Boolean))];
    if(cheias.length===1&&row.filter(c=>!vazio(c)).length>=1){
      const mm=lerMes(cheias[0]);
      if(mm){ctx={mes:mm.mes,ano:mm.ano||ctx.ano||a.ctx.ano};dataSec=null;yield {r,tipo:"titulo"};continue;}
      const k=row.findIndex(c=>!vazio(c)),v=row[k];
      if(row.filter(c=>!vazio(c)).length===1&&(typeof v==="string"?formaDeData(v)||/\d{1,2} (de )?[a-z]{3}/.test(norm(v)):v>=25000)){
        const d=lerData(v,ctx,tx[k]);if(d){dataSec=d;yield {r,tipo:"titulo"};continue;}
      }
    }
    yield {r,tipo:"dados",row,tx,ctx,dataSec};
  }
}
// o que tem numa coluna: quantas células parecem data, valor, nome, situação, entrada/saída
function perfil(a,i){
  if(a.pf[i])return a.pf[i];
  const p={n:0,dt:0,val:0,txt:0,sit:0,tipo:0,dist:new Set(),saida:0};
  for(const L of percorre(a)){
    if(L.tipo!=="dados")continue;if(p.n>=400)break;
    const c=L.row[i],t=String(L.tx[i]==null?"":L.tx[i]).trim();
    if(vazio(c)||ehTotal(t))continue;
    p.n++;
    if(lerData(c,L.ctx,t))p.dt++;
    else if(lerValor(c)!=null)p.val++;
    if(/\p{L}/u.test(t)){p.txt++;p.dist.add(norm(t));}
    if(situ(c,t,L.ctx).pago!=null)p.sit++;
    const n=norm(t);if(TIPO_S.test(n)||TIPO_E.test(n)){p.tipo++;if(TIPO_S.test(n))p.saida++;}
  }
  p.dist=p.dist.size;
  return a.pf[i]=p;
}
// cada aba sugere as suas colunas: pelo título, conferido pelo conteúdo; sem título que ajude, só pelo conteúdo
const TIT={data:/^(data|dia|date|dt)\b|\b(data|dia)\b/,despesa:/despesa|saida|gasto|custo|debito/,
  receita:/valor|recebid|entrada|receita|honorario|preco|\btotal\b|^r\b|quantia|montante|credito/,
  tipo:/^tipo\b|natureza|movimenta|entrada saida|operacao/,
  situacao:/situac|status|\bpago\b|pagou|recebeu|quitad|pagamento|pgto|\bpg\b/,
  nome:/paciente|cliente|nome|descri|historico|referente|pessoa|atendid/};
const NAO_DATA=/pagamento|pago|pgto|nasc|vencim/;
function autoColunas(a){
  const out={},usados=new Set(),N=a.nomes.length,tit=i=>a.h>=0?norm(a.nomes[i]):"",idx=[...Array(N).keys()];
  const r=(p,k)=>p.n?p[k]/p.n:0;
  const OK={data:p=>r(p,"dt")>=0.5,receita:p=>r(p,"val")>=0.5,despesa:p=>r(p,"val")>=0.3,tipo:p=>r(p,"tipo")>=0.6,
    situacao:p=>r(p,"sit")>=0.4,nome:p=>r(p,"txt")>=0.5};
  const CONT={data:p=>r(p,"dt")>=0.6,receita:p=>r(p,"val")>=0.8,tipo:p=>r(p,"tipo")>=0.8&&p.saida>0,
    situacao:p=>r(p,"sit")>=0.8&&r(p,"txt")>=0.5,nome:p=>r(p,"txt")>=0.8&&p.dist>=2&&r(p,"sit")<0.5&&r(p,"tipo")<0.5};
  const pega=(c,i)=>{if(i!=null&&i>=0){out[c]=i;usados.add(i);}};
  ["data","despesa","receita","tipo","situacao","nome"].forEach(c=>{
    const livres=idx.filter(i=>!usados.has(i)&&perfil(a,i).n>0);
    let i=livres.find(i=>TIT[c].test(tit(i))&&!(c==="data"&&NAO_DATA.test(tit(i)))&&OK[c](perfil(a,i)));
    if(i==null)i=livres.find(i=>TIT[c].test(tit(i))&&OK[c](perfil(a,i)));
    if(i==null&&CONT[c])i=livres.find(i=>CONT[c](perfil(a,i))&&!Object.keys(TIT).some(o=>o!==c&&TIT[o].test(tit(i))));
    // por último, só o título (a coluna se chama Data, mas não entendi o que tem nela: a conferência diz o quê)
    if(i==null&&(c==="data"||c==="receita"))i=livres.find(i=>TIT[c].test(tit(i))&&!(c==="data"&&NAO_DATA.test(tit(i))));
    pega(c,i);
  });
  return out;
}
// grade: pacientes nas linhas e datas (ou meses) nas colunas; ou datas nas linhas e pacientes nas colunas
function detectaGrade(a){
  if(a.h<0)return null;
  const hr=a.raw[a.h]||[],ht=a.txt[a.h]||[],cols=[];
  hr.forEach((c,i)=>{
    const t=String(ht[i]==null?"":ht[i]).trim();if(vazio(c)||ehTotal(t))return;
    const d=lerData(c,a.ctx,t);if(d){cols.push({i,data:d});return;}
    const m=lerMes(t);if(m)cols.push({i,data:(m.ano||a.ctx.ano||I.ano)+"-"+dois(m.mes)+"-01",soMes:true,mes:m.mes,anoFixo:!!(m.ano||a.ctx.ano)});
  });
  const fora=new Set(cols.map(c=>c.i)),r=(p,k)=>p.n?p[k]/p.n:0;
  const valorCol=a.nomes.findIndex((n,i)=>!fora.has(i)&&/valor|preco|honorario/.test(norm(n))&&r(perfil(a,i),"val")>=0.5);
  if(cols.length>=3){
    const nomeCol=a.nomes.findIndex((n,i)=>!fora.has(i)&&r(perfil(a,i),"txt")>=0.6&&perfil(a,i).dist>=2);
    if(nomeCol>=0)return {tipo:"datas",cols,nomeCol,valorCol};
  }
  const pac=[];ht.forEach((t,i)=>{t=String(t==null?"":t).trim();if(!t||i===a.auto.data)return;const m=casaImport(t);if(m.pid||m.sug)pac.push({i,nome:t});});
  if(pac.length>=2&&a.auto.data!=null)return {tipo:"pacientes",cols:pac,dataCol:a.auto.data,valorCol:-1};
  return null;
}
function montarColunas(){
  const vistos=new Map();
  I.abas.filter(a=>I.sel.has(a.nome)&&!a.usarGrade).forEach(a=>a.nomes.forEach((n,i)=>{
    const k=chaveCol(n,i);if(!vistos.has(k))vistos.set(k,{k,nome:n,ex:[]});
    const c=vistos.get(k);
    for(let r=a.h+1;r<a.txt.length&&c.ex.length<3;r++){const v=String((a.txt[r]||[])[i]==null?"":(a.txt[r]||[])[i]).trim();if(v&&!c.ex.includes(v))c.ex.push(v);}
  }));
  I.cols=[...vistos.values()];
  I.map={};I.nenhuma=new Set();
  CAMPOS.forEach(([c])=>{
    const a=I.abas.find(a=>I.sel.has(a.nome)&&!a.usarGrade&&a.auto[c]!=null);
    I.map[c]=a?chaveCol(a.nomes[a.auto[c]],a.auto[c]):"";
  });
}
// em cada aba, a coluna de cada campo: a que ela escolheu (se a aba tem), senão a que a aba sugere
function resolve(a){
  const ci={};
  CAMPOS.forEach(([c])=>{
    const k=I.map[c];let i=k?a.nomes.findIndex((n,j)=>chaveCol(n,j)===k):-1;
    if(i<0&&!I.nenhuma.has(c)&&a.auto[c]!=null)i=a.auto[c];
    ci[c]=i;
  });
  if(ci.despesa===ci.receita)ci.despesa=-1;
  return ci;
}
// a aba tem um mês para as linhas sem data: no nome, num título acima do cabeçalho ou no meio das linhas
const temMes=a=>{if(a.ctx.mes)return true;for(const L of percorre(a))if(L.tipo==="titulo"||L.tipo==="dados"&&L.ctx.mes)return true;return false;};

/* ---------- nomes: só liga quando bate de verdade ---------- */
function casaForte(texto,lista){
  const t=" "+norm(texto)+" ",tem=w=>!!w&&t.includes(" "+w+" ");
  const ps=(lista||[]).map(p=>{const ws=norm(p.name).split(" ").filter(Boolean);return {id:p.id,ws,full:ws.join(" ")};}).filter(x=>x.ws.length);
  const inteiro=ps.filter(x=>x.ws.length>1&&tem(x.full)).sort((a,b)=>b.full.length-a.full.length);if(inteiro.length)return inteiro[0].id;
  const dois=ps.filter(x=>tem(x.ws[0])&&x.ws.slice(1).some(w=>w.length>=3&&tem(w)));if(dois.length===1)return dois[0].id;
  const so=ps.filter(x=>x.ws.length===1&&norm(texto)===x.full);return so.length===1?so[0].id:null;
}
function casaImport(nome){
  const k=norm(nome);if(!k)return {pid:null};
  if(temProp(I.manual,k))return {pid:I.manual[k],manual:true,sug:T.casaNome(nome,I.todas)};
  const f=casaForte(nome,I.todas);if(f)return {pid:f,forte:true};
  return {pid:null,sug:T.casaNome(nome,I.todas)};
}

/* ---------- interpretar ---------- */
const MOTIVOS={
  dataInexistente:["com data que não existe","confira o dia e o mês"],
  dataRuim:["com data que não entendi","use dia/mês/ano, como 05/03/2025"],
  semData:["com valor mas sem data","preencha a data na planilha"],
  valorRuim:["com valor que não entendi","deixe só o número, como 150,00"],
  semValor:["sem valor (faltas, desmarcações, anotações)",""],
  marcaSemValor:["marcadas só com “x”, sem valor","diga acima o valor de cada sessão"],
  celulaRuim:["com células que não entendi","deixe só o valor, como 150,00"]};
function interpretar(){
  const itens=[],ign={c:{},ex:{},linhas:[],total:0,cab:0,herdou:0,soMes:0,sitDesc:[],porAba:[]};
  const fora=(a,r,mot,amostra)=>{ign.c[mot]=(ign.c[mot]||0)+1;
    if(amostra){const e=ign.ex[mot]=ign.ex[mot]||[];const s=String(amostra).slice(0,30);if(e.length<3&&!e.includes(s))e.push(s);}
    if(ign.linhas.length<300)ign.linhas.push({aba:a.nome,linha:r+a.r0+1,mot,amostra:String(amostra||"").slice(0,60)});};
  I.abas.filter(a=>I.sel.has(a.nome)).forEach(a=>{
    const antes=itens.length,antesIgn=ign.linhas.length,push=x=>itens.push({...x,aba:a.nome});
    let falta="";
    if(a.usarGrade&&a.grade)interpretaGrade(a,push,fora,ign);
    else falta=interpretaLinhas(a,push,fora,ign);
    ign.porAba.push({aba:a.nome,n:itens.length-antes,fora:ign.linhas.length-antesIgn,falta,grade:a.usarGrade&&!!a.grade});
  });
  itens.forEach(x=>{if(x.despesa)return;const m=casaImport(x.nome);x.pid=m.pid;x.sug=m.sug||null;x.forte=!!m.forte;});
  return {itens,ign};
}
function interpretaLinhas(a,push,fora,ign){
  const ci=resolve(a);
  if(ci.receita<0&&ci.despesa<0)return "não achei coluna de valor";
  if(ci.data<0&&!temMes(a))return "não achei coluna de data";
  const pfSit=ci.situacao>=0?perfil(a,ci.situacao):null,sitEhData=!!(pfSit&&pfSit.n&&pfSit.dt/pfSit.n>=0.5);
  let ult=null;
  for(const L of percorre(a)){
    if(L.tipo==="cab"){ign.cab++;continue;}
    if(L.tipo!=="dados")continue;
    const {row,tx,ctx,r}=L,cel=c=>ci[c]>=0?row[ci[c]]:null,tt=c=>ci[c]>=0?String(tx[ci[c]]==null?"":tx[ci[c]]).trim():"";
    const prim=tx.find(t=>String(t==null?"":t).trim());
    if(ehTotal(prim)||ehTotal(tt("nome"))||ehTotal(tt("data"))){ign.total++;continue;}
    let data=null,soMes=false,herdou=false;const vD=cel("data");
    if(ci.data>=0&&!vazio(vD)){
      data=lerData(vD,ctx,tt("data"));
      if(!data){const mm=lerMes(tt("data"));if(mm){data=(mm.ano||ctx.ano||I.ano)+"-"+dois(mm.mes)+"-01";soMes=true;}}
    }else if(L.dataSec)data=L.dataSec;
    else if(ci.data>=0&&ult){data=ult;herdou=true;}
    else if(ctx.mes){data=(ctx.ano||I.ano)+"-"+dois(ctx.mes)+"-01";soMes=true;}
    if(data&&!herdou&&!soMes&&ci.data>=0&&!vazio(vD))ult=data;
    const rec=ci.receita>=0?lerValor(cel("receita")):null,desp=ci.despesa>=0?lerValor(cel("despesa")):null;
    let tipoDesp=null;if(ci.tipo>=0){const t=norm(tt("tipo"));if(TIPO_S.test(t))tipoDesp=true;else if(TIPO_E.test(t))tipoDesp=false;}
    const nome=tt("nome").slice(0,200);
    let s={pago:null};
    if(ci.situacao>=0){s=situ(cel("situacao"),tt("situacao"),ctx);if(s.pago==null&&!tt("situacao")&&sitEhData)s={pago:false};
      if(s.desconhecido&&ign.sitDesc.length<3&&!ign.sitDesc.includes(s.desconhecido))ign.sitDesc.push(s.desconhecido.slice(0,30));}
    const pago=s.pago==null?I.pagoPadrao:s.pago;
    let achou=false;
    if(data&&rec){const d=tipoDesp!=null?tipoDesp:rec<0;push({despesa:d,data,valor:Math.abs(rec),nome,pago:d?true:pago,pagoEm:s.em||null,linha:r+a.r0+1,soMes,herdou});achou=true;}
    if(data&&desp){push({despesa:true,data,valor:Math.abs(desp),nome,pago:true,linha:r+a.r0+1,soMes,herdou});achou=true;}
    if(achou){if(herdou)ign.herdou++;if(soMes)ign.soMes++;continue;}
    const td=tt("data"),tv=tt("receita")||tt("despesa"),temV=!!tv&&(rec||desp);
    const soDia=/^\d{1,2}$/.test(td)&&ctx.mes;
    if(!data&&td)fora(a,r,formaDeData(td)||soDia?"dataInexistente":"dataRuim",soDia?dois(td)+"/"+dois(ctx.mes)+"/"+(ctx.ano||I.ano):td);
    else if(!data&&(rec||desp))fora(a,r,"semData",tv||nome);
    else if(data&&tv&&rec==null&&desp==null)fora(a,r,"valorRuim",tv);
    else if(!temV)fora(a,r,"semValor",nome||td);
  }
  return "";
}
function interpretaGrade(a,push,fora,ign){
  const g=a.grade;
  const valorDe=(row,vCel,t,ctxNome,data,soMes,linha)=>{
    const tn=norm(t);
    if(vazio(vCel)||vCel===false||!tn&&typeof vCel!=="number")return;
    if(FALTA.test(tn))return;
    const s=situ(null,t,{}),pago=/\b(pendente|pend|nao|a receber|devendo|deve)\b/.test(tn)?false:s.pago==null||s.em?I.pagoPadrao:s.pago;
    const sessao=g.valorCol>=0?lerValor(row[g.valorCol]):I.valorX;
    let v=typeof vCel==="boolean"?(vCel?1:null):lerValor(vCel);
    if(v==null&&(MARCA.test(tn)||/[✓✔☑]/.test(t)))v=1;
    if(v==null){fora(a,linha-a.r0-1,"celulaRuim",t);return;}
    if(v===0)return;
    // número pequeno e inteiro (1 a 8) é a quantidade de sessões
    if(Number.isInteger(v)&&v>=1&&v<=8){
      if(!sessao){fora(a,linha-a.r0-1,"marcaSemValor",t);return;}
      for(let k=0;k<v;k++)push({despesa:false,data,valor:sessao,nome:ctxNome,pago,linha,soMes});
      if(soMes)ign.soMes+=v;return;
    }
    push({despesa:false,data,valor:Math.abs(v),nome:ctxNome,pago,linha,soMes});if(soMes)ign.soMes++;
  };
  for(const L of percorre(a)){
    if(L.tipo==="cab"){ign.cab++;continue;}
    if(L.tipo!=="dados")continue;
    const {row,tx,r,ctx}=L,linha=r+a.r0+1,txt=i=>String(tx[i]==null?"":tx[i]).trim();
    if(g.tipo==="datas"){
      const nome=txt(g.nomeCol);if(!nome)continue;if(ehTotal(nome)){ign.total++;continue;}
      g.cols.forEach(c=>{const d=c.soMes&&!c.anoFixo&&ctx.ano?ctx.ano+c.data.slice(4):c.data;valorDe(row,row[c.i],txt(c.i),nome.slice(0,200),d,!!c.soMes,linha);});
    }else{
      const vD=row[g.dataCol];if(ehTotal(txt(g.dataCol))){ign.total++;continue;}
      const data=lerData(vD,ctx,txt(g.dataCol));
      if(!data){if(g.cols.some(c=>!vazio(row[c.i])))fora(a,r,formaDeData(txt(g.dataCol))?"dataInexistente":txt(g.dataCol)?"dataRuim":"semData",txt(g.dataCol));continue;}
      g.cols.forEach(c=>valorDe(row,row[c.i],txt(c.i),c.nome.slice(0,200),data,false,linha));
    }
  }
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
    // sem paciente ligada: conta como já lançado também o que foi lançado para a paciente sugerida (importar de novo não duplica)
    novos=itens.filter(x=>{const ks=[chave(x.data,x.valor,x.despesa,x.despesa?null:x.pid)];if(!x.despesa&&!x.pid&&x.sug)ks.push(chave(x.data,x.valor,false,x.sug));
      const k=ks.find(k=>cont[k]);if(k){cont[k]--;ja++;return false;}return true;});
  }
  I.previa={itens:novos,ign,ja,lidos:itens.length};
}

/* ---------- tela ---------- */
const brl=n=>Number(n||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const ddmmaa=k=>k.slice(8,10)+"/"+k.slice(5,7)+"/"+k.slice(2,4);
const nomePac=id=>{const p=I.todas.find(x=>x.id===id);return p?p.name:"";};
const aspas=xs=>xs.map(x=>"“"+esc(x)+"”").join(", ");
// embaixo de cada escolha de coluna: o que a coluna tem, para ela ver na hora se escolheu certo
function estat(c){
  let n=0,bom=0,ex=[],extra={rec:0,pac:0,pago:0,nao:0,s:0,e:0},alguma=false,mesAba=false,sitData=false;
  I.abas.filter(a=>I.sel.has(a.nome)&&!a.usarGrade).forEach(a=>{
    const i=resolve(a)[c];if(c==="data"&&temMes(a))mesAba=true;if(i<0)return;alguma=true;
    if(c==="situacao"){const p=perfil(a,i);if(p.n&&p.dt/p.n>=0.5)sitData=true;}
    for(const L of percorre(a)){
      if(L.tipo!=="dados")continue;
      const v=L.row[i],t=String(L.tx[i]==null?"":L.tx[i]).trim();if(vazio(v)||ehTotal(t))continue;
      n++;let b=false;
      if(c==="data")b=!!(lerData(v,L.ctx,t)||lerMes(t));
      else if(c==="receita"||c==="despesa")b=lerValor(v)!=null;
      else if(c==="nome"){b=/\p{L}/u.test(t);if(b&&casaForte(t,I.todas))extra.pac++;}
      else if(c==="situacao"){const s=situ(v,t,L.ctx);b=s.pago!=null;if(s.pago===true)extra.pago++;if(s.pago===false)extra.nao++;}
      else if(c==="tipo"){const x=norm(t);b=TIPO_S.test(x)||TIPO_E.test(x);if(TIPO_S.test(x))extra.s++;else if(TIPO_E.test(x))extra.e++;}
      if(b)bom++;else if(ex.length<2&&!ex.includes(t))ex.push(t.slice(0,24));
    }
  });
  if(!alguma)return c==="data"?{cls:mesAba?"":"alerta",msg:mesAba?"Sem coluna de data: vale o mês da aba (ou do título acima das linhas), no dia 1.":"Escolha a coluna com o dia do atendimento."}:{cls:"",msg:""};
  if(!n)return {cls:"alerta",msg:"Esta coluna está vazia."};
  const nome={data:["data","datas"],receita:["valor","valores"],despesa:["valor","valores"],nome:["nome","nomes"],situacao:["situação","situações"],tipo:["tipo","tipos"]}[c];
  if(bom/n<0.5)return {cls:"alerta",msg:"Só "+bom+" de "+n+" parecem "+nome[1]+(ex.length?" (tem "+aspas(ex)+")":"")+". Será que é outra coluna?"};
  const det=c==="nome"?" · "+extra.pac+" com o nome de uma paciente cadastrada":c==="situacao"?(sitData?" · com a data em que pagou; em branco fica a receber":" · "+extra.pago+" pago"+(extra.pago===1?"":"s")+", "+extra.nao+" a receber"):c==="tipo"?" · "+extra.e+" entrada"+(extra.e===1?"":"s")+", "+extra.s+" saída"+(extra.s===1?"":"s"):"";
  return {cls:"ok",msg:"✓ "+plural(bom,nome[0],nome[1])+det+(bom<n?" · "+(n-bom)+" sem entender"+(ex.length?" ("+aspas(ex)+")":""):"")};
}
const modeloBtn='<button class="btn ghost cx-small" data-fimp="modelo">Baixar um modelo de planilha</button>';
function html(){
  const topo='<p class="hint">Traga os lançamentos de meses anteriores de uma planilha sua, em qualquer modelo (Excel, LibreOffice, Numbers ou CSV): uma linha por atendimento, uma aba por mês ou em grade (pacientes nas linhas e datas nas colunas). O painel reconhece as colunas, você confere antes e só então importa.</p>';
  if(I.etapa==="inicio")return topo+
    (I.erroArq?'<p class="fimp-aviso" role="alert">'+esc(I.erroArq)+'</p>':'')+
    '<div class="btns"><label class="btn'+(I.lendo?" disabled":"")+'" style="cursor:pointer;align-self:flex-start">'+(I.lendo?"Lendo a planilha…":"Escolher a planilha")+'<input type="file" id="fimp-arq" accept=".xlsx,.xlsm,.xlsb,.xls,.ods,.csv,.tsv,.numbers" hidden'+(I.lendo?" disabled":"")+'></label>'+(I.erroArq?modeloBtn:'')+'</div>'+
    (I.ultimos.length?'<p class="hint">Última importação: '+I.ultimos.length+' lançamentos. <button class="linkish" data-fimp="desfazer">Desfazer a última importação</button></p>':'');
  if(I.etapa==="colunas"){
    const sel=I.abas.filter(a=>I.sel.has(a.nome)),lin=sel.filter(a=>!a.usarGrade),grades=I.abas.filter(a=>a.grade&&I.sel.has(a.nome));
    const opc=(c)=>'<option value="">(nenhuma)</option>'+I.cols.map(x=>'<option value="'+esc(x.k)+'"'+(I.map[c]===x.k?" selected":"")+'>'+esc(x.nome)+(x.ex.length?' — ex.: '+esc(x.ex.slice(0,2).join(" · ")).slice(0,60):'')+'</option>').join("");
    const precisaX=grades.some(a=>a.usarGrade&&a.grade.valorCol<0);
    return topo+'<div class="fin-form"><h4>'+esc(I.arquivo)+'</h4>'+
      (I.abas.length>1?'<span class="eyebrow">Abas para importar</span><div class="fimp-abas">'+I.abas.map(a=>'<label><input type="checkbox" data-fimp-aba="'+esc(a.nome)+'"'+(I.sel.has(a.nome)?" checked":"")+'> '+esc(a.nome)+' <span class="muted">('+a.linhas+(a.grade?' · em grade':'')+(a.resumo&&!I.sel.has(a.nome)?' · parece um resumo':'')+(a.oculta?' · oculta':'')+')</span></label>').join("")+'</div>':'')+
      grades.map(a=>{const g=a.grade,ds=g.tipo==="datas"?g.cols.map(c=>c.data).sort():[];
        return '<div class="fimp-grade"><p><b>'+(I.abas.length>1?'Aba “'+esc(a.nome)+'”':'Esta planilha')+' está em grade:</b> '+
          (g.tipo==="datas"?'cada linha é uma paciente (coluna “'+esc(a.nomes[g.nomeCol])+'”) e cada coluna '+(g.cols.every(c=>c.soMes)?'um mês ('+g.cols.length+' meses; entram no dia 1)':'uma data ('+g.cols.length+' datas, de '+ddmmaa(ds[0])+' a '+ddmmaa(ds[ds.length-1])+')'):
            'cada coluna é uma paciente ('+g.cols.length+') e cada linha uma data (coluna “'+esc(a.nomes[g.dataCol])+'”)')+
          '. Cada célula com valor vira uma receita; “F” ou “falta” fica de fora.</p>'+
          '<label class="fimp-check"><input type="checkbox" data-fimp-grade="'+esc(a.nome)+'"'+(a.usarGrade?" checked":"")+'> Ler em grade</label></div>';}).join("")+
      (precisaX?'<div class="fin-campos"><label>Valor de cada sessão marcada só com “x” (ou com o número de sessões)<input type="text" id="fimp-xvalor" inputmode="decimal" placeholder="ex.: 150,00" value="'+(I.valorX?esc(String(I.valorX).replace(".",",")):"")+'"></label></div>':'')+
      (lin.length?'<span class="eyebrow">O que é cada coluna</span><p class="hint">Já escolhi pelo título e pelo que tem dentro de cada coluna. Confira o que aparece embaixo de cada uma.</p><div class="fin-campos fimp-cols">'+CAMPOS.map(([c,l])=>{const s=estat(c);
        return '<label>'+l+'<select data-fimp-col="'+c+'">'+opc(c)+'</select>'+(s.msg?'<small class="fimp-st '+s.cls+'" data-fimp-st="'+c+'">'+esc(s.msg)+'</small>':'')+'</label>';}).join("")+'</div>'+
        '<p class="hint">Sem coluna de data, vale o mês do nome da aba (ex.: “Março 2025”) ou o título de mês acima das linhas, no dia 1. Data em branco usa a da linha de cima. Valor negativo conta como despesa. Sem coluna de situação, tudo entra como '+(I.pagoPadrao?"já recebido":"a receber")+'.</p>':'')+
      '<div class="fin-campos"><label>Ano, quando a data não tiver<input type="number" id="fimp-ano" min="2000" max="2100" value="'+I.ano+'"></label>'+
      '<label class="fimp-check"><input type="checkbox" id="fimp-pago"'+(I.pagoPadrao?" checked":"")+'> Receitas já recebidas</label></div>'+
      (I.aviso?'<p class="fimp-aviso" id="fimp-aviso" role="alert">'+esc(I.aviso)+'</p>':'')+
      '<div class="btns"><button class="btn" data-fimp="conferir"'+(I.busy?" disabled":"")+'>'+(I.busy?"Conferindo…":"Conferir")+'</button><button class="btn ghost" data-fimp="cancelar">Cancelar</button></div></div>';
  }
  const pv=I.previa,its=pv.itens,rec=its.filter(x=>!x.despesa),desp=its.filter(x=>x.despesa),ig=pv.ign;
  const nomes={};rec.filter(x=>x.nome&&!x.forte).forEach(x=>{const k=norm(x.nome);(nomes[k]=nomes[k]||{nome:x.nome,n:0,sug:x.sug,pid:x.pid}).n++;});
  const ns=Object.entries(nomes).sort((a,b)=>b[1].n-a[1].n).slice(0,60),comSug=ns.filter(([k,x])=>x.sug&&!temProp(I.manual,k));
  const datas=its.map(x=>x.data).sort();
  const motivos=Object.keys(MOTIVOS).filter(m=>ig.c[m]);
  const linhaMot=m=>'<li><b>'+plural(ig.c[m],"linha")+'</b> '+MOTIVOS[m][0]+(ig.ex[m]&&ig.ex[m].length&&m!=="semValor"?' ('+aspas(ig.ex[m])+')':'')+(MOTIVOS[m][1]?': '+MOTIVOS[m][1]:'')+'.</li>';
  const multi=pv.ign.porAba.length>1;
  // nada para importar: por quê e o que fazer, sem rodeio
  const nada=()=>{
    if(pv.ja&&!motivos.length&&pv.lidos===pv.ja)return '<p class="fimp-aviso" role="alert"><b>Nada para importar:</b> '+(pv.ja>1?'os '+pv.ja+' lançamentos desta planilha já estavam':'o lançamento desta planilha já estava')+' no Financeiro (mesma data, valor e paciente).</p>';
    const abas=ig.porAba.filter(x=>x.falta);
    return '<div class="fimp-aviso" role="alert"><p><b>Nada para importar.</b> Não consegui tirar nenhum lançamento desta planilha. O que encontrei:</p><ul>'+
      abas.map(x=>'<li>'+(multi?'Aba “'+esc(x.aba)+'”: ':'')+x.falta+(x.falta.includes("data")?': escolha em “Data” a coluna com o dia do atendimento (Voltar às colunas).':': escolha em “Valor recebido” a coluna com o valor (Voltar às colunas).')+'</li>').join("")+
      (ig.ex.dataRuim?'<li>Não entendi datas como '+aspas(ig.ex.dataRuim)+': use dia/mês/ano, como 05/03/2025.</li>':'')+
      (ig.ex.dataInexistente?'<li>Datas que não existem, como '+aspas(ig.ex.dataInexistente)+'.</li>':'')+
      (ig.ex.valorRuim?'<li>Não entendi valores como '+aspas(ig.ex.valorRuim)+': use só o número, como 150,00.</li>':'')+
      (ig.c.semValor&&!ig.ex.valorRuim?'<li>'+plural(ig.c.semValor,"linha")+' sem valor na coluna escolhida'+(ig.c.semValor>3?': confira se a coluna do valor é essa':'')+'.</li>':'')+
      (ig.c.semData?'<li>'+plural(ig.c.semData,"linha")+' com valor, mas sem data.</li>':'')+
      (ig.c.marcaSemValor?'<li>'+plural(ig.c.marcaSemValor,"célula")+' marcada'+(ig.c.marcaSemValor>1?'s':'')+' só com “x” ou com o número de sessões: diga o valor de cada sessão (Voltar às colunas).</li>':'')+
      (pv.ja?'<li>'+pv.ja+' já estava'+(pv.ja>1?'m':'')+' lançado'+(pv.ja>1?'s':'')+' e não entra'+(pv.ja>1?'m':'')+' de novo.</li>':'')+
      '</ul><p>Se nada disso resolver, o jeito mais garantido é uma aba com três colunas: <b>Data</b> (05/03/2025), <b>Paciente</b> e <b>Valor</b> (150,00), uma linha por atendimento.</p>'+modeloBtn+'</div>';
  };
  return topo+'<div class="fin-form"><h4>Conferir antes de importar</h4>'+
    (its.length?'<p><b>'+rec.length+'</b> receita'+(rec.length===1?'':'s')+' ('+brl(rec.reduce((a,x)=>a+x.valor,0))+') e <b>'+desp.length+'</b> despesa'+(desp.length===1?'':'s')+' ('+brl(desp.reduce((a,x)=>a+x.valor,0))+'), de '+ddmmaa(datas[0])+' a '+ddmmaa(datas[datas.length-1])+'.</p>':nada())+
    (x=>x?'<p class="hint">'+x+'</p>':'')([pv.ja&&its.length?pv.ja+' já estava'+(pv.ja>1?'m':'')+' lançado'+(pv.ja>1?'s':'')+' (mesma data, valor e paciente) e não entra'+(pv.ja>1?'m':'')+' de novo':pv.ja&&!its.length?pv.ja+' já estava'+(pv.ja>1?'m':'')+' lançado'+(pv.ja>1?'s':''):'',
      ig.total?plural(ig.total,"linha")+' de total ignorada'+(ig.total>1?'s':''):'',
      ig.herdou?plural(ig.herdou,"linha")+' sem data usou a data da linha de cima':'',
      ig.soMes?plural(ig.soMes,"lançamento")+' só com o mês (entra'+(ig.soMes>1?'m':'')+' no dia 1)':'',
      ig.sitDesc.length?'situação que não entendi ('+aspas(ig.sitDesc)+') entra como '+(I.pagoPadrao?'já recebido':'a receber'):''].filter(Boolean).join(" · "))+
    (multi&&its.length?'<ul class="fimp-res">'+ig.porAba.map(x=>'<li><b>'+esc(x.aba)+'</b>'+(x.grade?' (em grade)':'')+': '+(x.n?plural(x.n,"lançamento"):'<span class="fimp-ruim">nada'+(x.falta?' — '+x.falta:x.fora?' — veja abaixo o que ficou de fora':'')+'</span>')+'</li>').join("")+'</ul>':'')+
    (its.length&&motivos.length?'<div class="fimp-fora"><span class="eyebrow">Ficaram de fora</span><ul>'+motivos.map(linhaMot).join("")+'</ul>'+
      '<details><summary>Ver cada linha (aba e número da linha na planilha)</summary><table class="fimp-linhas"><tbody>'+ig.linhas.filter(x=>x.mot!=="semValor").slice(0,150).map(x=>
        '<tr><td>'+(multi?esc(x.aba)+' · ':'')+'linha '+x.linha+'</td><td>'+MOTIVOS[x.mot][0]+'</td><td data-pv>'+esc(x.amostra)+'</td></tr>').join("")+'</tbody></table></details></div>':'')+
    (ns.length?'<span class="eyebrow">Nomes para conferir</span><p class="hint">Estes nomes não batem com o nome completo de uma paciente cadastrada, então entram <b>como estão escritos</b> (pode ser alguém que não é mais paciente). Se for uma paciente, escolha ao lado.</p>'+
      (comSug.length?'<div class="btns"><button class="btn ghost cx-small" data-fimp="sugestoes">Usar as sugestões ('+comSug.length+')</button></div>':'')+
      '<ul class="fimp-nomes">'+ns.map(([k,x])=>{const sug=x.sug&&nomePac(x.sug),atual=temProp(I.manual,k)?I.manual[k]||"":"";
      return '<li'+(atual?' class="feito"':'')+'><span><span data-pv>'+esc(x.nome)+'</span> <span class="muted">('+x.n+')</span>'+(sug&&!atual?' <span class="muted">· parece <span data-pv>'+esc(sug)+'</span></span>':'')+'</span><select data-fimp-liga="'+esc(k)+'"><option value="">Deixar como está escrito</option>'+
      (sug?'<option value="'+esc(x.sug)+'"'+(atual===x.sug?" selected":"")+' data-pv>'+esc(sug)+' (sugestão)</option>':'')+
      I.todas.filter(p=>p.id!==x.sug).map(p=>'<option value="'+esc(p.id)+'"'+(atual===p.id?" selected":"")+' data-pv>'+esc(p.name)+'</option>').join("")+'</select></li>';}).join("")+'</ul>':'')+
    (its.length?'<div class="fimp-previa"><table><thead><tr><th>Data</th><th>Tipo</th><th>Na planilha</th><th>Paciente</th><th>Valor</th><th>Situação</th></tr></thead><tbody>'+its.slice(0,25).map(x=>
      '<tr><td>'+ddmmaa(x.data)+'</td><td>'+(x.despesa?"Despesa":"Receita")+'</td><td data-pv>'+esc(x.nome||"—")+'</td><td data-pv>'+(x.despesa?"":x.pid?esc(nomePac(x.pid)):'<span class="muted">como está escrito</span>')+'</td><td>'+brl(x.valor)+'</td><td>'+(x.despesa?"":x.pago?"Recebido":"A receber")+'</td></tr>').join("")+
      '</tbody></table>'+(its.length>25?'<p class="hint">Mostrando 25 de '+its.length+'.</p>':'')+'</div>':'')+
    '<div class="btns">'+(its.length?'<button class="btn" data-fimp="importar"'+(I.busy?" disabled":"")+'>'+(I.busy?"Importando…":"Importar "+its.length+" lançamento"+(its.length>1?"s":""))+'</button>':'')+
      '<button class="btn ghost" data-fimp="voltar">Voltar às colunas</button><button class="btn ghost" data-fimp="cancelar">Cancelar</button></div></div>';
}
function pintar(){const el=document.getElementById("fimp-root");if(el)el.innerHTML=html();}

/* ---------- ações ---------- */
async function importar(){
  const its=I.previa.itens,linhas=its.map(x=>{
    if(x.despesa)return {tipo:"despesa",data:x.data,valor:x.valor,descricao:(x.nome||"Despesa").slice(0,200)};
    // ligada a uma paciente: guarda o que estava escrito quando não é o próprio nome dela
    const pn=x.pid?norm(nomePac(x.pid)):"",escrito=norm(x.nome);
    return {tipo:"sessao",data:x.data,valor:x.valor,patient_id:x.pid||null,pago_em:x.pago?(x.pagoEm||x.data):null,
      descricao:(x.pid?(escrito&&!pn.includes(escrito)?x.nome:""):x.nome||"").slice(0,200)};
  });
  const ids=[];let erro=null;
  for(let i=0;i<linhas.length;i+=200){
    const {data,error}=await I.sb.from("fin_lancamentos").insert(linhas.slice(i,i+200)).select("id");
    if(error){erro=error;break;}
    (data||[]).forEach(r=>ids.push(r.id));
  }
  I.ultimos=ids;
  return {ids,erro};
}
function baixarModelo(){
  const csv="﻿Data;Paciente;Valor;Pago\n05/03/2025;Nome da paciente;150,00;sim\n12/03/2025;Nome da paciente;150,00;não\n12/03/2025;Aluguel da sala;-800,00;sim\n";
  const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));a.download="modelo-financeiro.csv";
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
async function reconferir(){I.busy=true;try{await conferir();}catch(_){}I.busy=false;pintar();}
document.addEventListener("click",async e=>{
  const b=e.target.closest("[data-fimp]");if(!b||I.busy)return;
  const act=b.dataset.fimp;
  if(act==="modelo"){baixarModelo();return;}
  if(act==="cancelar"){I.etapa="inicio";I.previa=null;I.abas=[];I.aviso="";I.erroArq="";pintar();return;}
  if(act==="voltar"){I.etapa="colunas";pintar();return;}
  if(act==="sugestoes"){(I.previa?I.previa.itens:[]).forEach(x=>{if(!x.despesa&&x.sug&&!x.forte){const k=norm(x.nome);if(!temProp(I.manual,k))I.manual[k]=x.sug;}});await reconferir();return;}
  if(act==="conferir"){
    if(!I.sel.size){avisar("Escolha pelo menos uma aba para importar (as caixinhas no alto).");return;}
    const lin=I.abas.filter(a=>I.sel.has(a.nome)&&!a.usarGrade);
    if(lin.length){
      const cis=lin.map(a=>({a,ci:resolve(a)}));
      const semData=cis.every(({a,ci})=>ci.data<0&&!temMes(a)),semValor=cis.every(({ci})=>ci.receita<0&&ci.despesa<0);
      const algumNumero=lin.some(a=>a.nomes.some((_,i)=>{const p=perfil(a,i);return p.dt||p.val;}));
      if(semData&&semValor&&!algumNumero){avisar("Não achei nesta planilha nenhuma coluna com datas nem com valores, só textos. Confira se é o arquivo certo: a importação precisa de pelo menos a data e o valor de cada atendimento. Se as colunas existem, escolha em “Data” e em “Valor recebido”, logo acima.");return;}
      if(semData){avisar("Falta dizer qual coluna é a Data: não achei nenhuma coluna com datas. Escolha em “Data”, logo acima, a coluna com o dia do atendimento. Se a planilha não tem datas, mas tem uma aba por mês (ex.: “Março 2025”), marque essas abas.");return;}
      if(cis.every(({ci})=>ci.receita<0&&ci.despesa<0)){avisar("Falta dizer qual coluna tem o valor: escolha em “Valor recebido (receita)” ou em “Valor de despesa”, logo acima.");return;}
    }
    I.aviso="";I.busy=true;pintar();
    let falhou=false;try{await conferir();I.etapa="conferir";}catch(_){falhou=true;}
    I.busy=false;pintar();
    if(falhou)avisar("Não consegui comparar com o que já está lançado (sem internet?). Confira a conexão e aperte Conferir de novo.");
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
    I.erroArq=erroDoTipo(f.name);if(I.erroArq){pintar();T.toast("Esse arquivo não é uma planilha.");return;}
    I.lendo=true;I.manual={};pintar();
    try{await ler(f);}
    catch(err){I.lendo=false;
      I.erroArq=/password|encrypt|protect|senha/i.test(String(err&&err.message))?"Esta planilha tem senha. Abra no Excel, tire a senha (ou salve uma cópia sem senha) e importe de novo."
        :"Não consegui abrir “"+f.name+"”. O arquivo pode estar corrompido ou ser de outro tipo com o nome de planilha. Abra no Excel, LibreOffice ou Google Planilhas e salve de novo como .xlsx (ou .csv); se ainda assim não der, use o modelo abaixo.";
      pintar();T.toast("Não consegui ler esse arquivo.");return;}
    I.lendo=false;I.arquivo=f.name;I.manual={};
    if(!I.abas.length){I.erroArq="Não achei linhas com dados em “"+f.name+"”: as abas estão vazias ou só têm títulos. Confira se é o arquivo certo (e se os lançamentos não estão numa aba escondida).";pintar();T.toast("Planilha sem dados.");return;}
    I.erroArq="";
    const boas=I.abas.filter(a=>!a.resumo&&!a.oculta);
    I.sel=new Set((boas.length?boas:I.abas).map(a=>a.nome));montarColunas();I.aviso="";I.etapa="colunas";pintar();return;
  }
  const preserva=fn=>{const m={...I.map},nn=new Set(I.nenhuma);fn();montarColunas();
    Object.entries(m).forEach(([c,v])=>{if(v&&I.cols.some(x=>x.k===v))I.map[c]=v;});nn.forEach(c=>{I.nenhuma.add(c);I.map[c]="";});pintar();};
  if(t.dataset.fimpAba!=null){preserva(()=>{if(t.checked)I.sel.add(t.dataset.fimpAba);else I.sel.delete(t.dataset.fimpAba);});return;}
  if(t.dataset.fimpGrade!=null){const a=I.abas.find(x=>x.nome===t.dataset.fimpGrade);if(a)preserva(()=>{a.usarGrade=t.checked;});return;}
  if(t.dataset.fimpCol){const c=t.dataset.fimpCol;I.map[c]=t.value;if(t.value)I.nenhuma.delete(c);else I.nenhuma.add(c);I.aviso="";pintar();return;}
  if(t.id==="fimp-xvalor"){const v=lerValor(t.value);I.valorX=v&&v>0?v:null;return;}
  if(t.id==="fimp-ano"){const n=Number(t.value);if(n>=2000&&n<=2100)I.ano=n;return;}
  if(t.id==="fimp-pago"){I.pagoPadrao=t.checked;return;}
  if(t.dataset.fimpLiga!=null){
    const k=t.dataset.fimpLiga;if(t.value)I.manual[k]=t.value;else I.manual[k]=null;
    await reconferir();
  }
});

window.TrilhaFinImport={
  html(){return '<div id="fimp-root" class="fimp">'+html()+'</div>';},
  mount(ctx){I.sb=ctx.sb;I.todas=ctx.todas||[];I.depois=ctx.depois||null;},
  // para os testes
  _lerData:(v,aba)=>lerData(v,mesDaAba(aba||"")),_lerValor:lerValor,_lerMes:lerMes,_situ:(v,t)=>situ(v,t,{}),_casaForte:(t,l)=>casaForte(t,l)
};
})();
