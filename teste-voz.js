'use strict';
/* Página de TESTE do lançamento por voz do Meu Bolso. Não tem login, não lê nem grava nenhum dado. */
const MES=['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
const MESL=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const TIPOS=['Renda','Reembolso','Transferência','Despesa','Investimento','Vale (benefício)'];
const CATS_PADRAO={
 'Renda':['Salário','Comissão','Aluguel recebido','Férias','Restituição IR','Outras entradas'],
 'Reembolso':['Reembolso'],
 'Transferência':['Saldo do mês anterior','Saldo separado','Resgate da reserva'],
 'Despesa':['Moradia','Financiamento','Carro','Cartão de crédito','Alimentação','Saúde','Dívidas e parcelas','Cuidados pessoais','Família e presentes','Lazer e esporte','Oferta e doações','Viagem','Imprevistos','Outros'],
 'Investimento':['Renda fixa','Renda variável','Reserva de emergência'],
 'Vale (benefício)':['Vale alimentação']};
const ENTRADA=new Set(['Renda','Reembolso','Transferência']);
const settings=()=>({catsExtra:{},catsOcultas:{}});
function cats(tipo){const s=settings();const base=(CATS_PADRAO[tipo]||[]).filter(c=>!(s.catsOcultas[tipo]||[]).includes(c));return base.concat((s.catsExtra[tipo]||[]).filter(c=>!base.includes(c)));}
function parseBR(s){if(typeof s==='number')return s;s=String(s||'').replace(/R\$|\s/g,'');if(!s)return 0;if(s.includes(','))s=s.replace(/\./g,'').replace(',','.');else if(/^-?\d{1,3}(\.\d{3})+$/.test(s))s=s.replace(/\./g,'');const n=parseFloat(s);return isFinite(n)?Math.round(n*100)/100:0;}
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const uid=()=>(crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2)).replace(/-/g,'').slice(0,12);
const pad=m=>String(m+1).padStart(2,'0');
const hoje=new Date(); let ano=hoje.getFullYear(), cur=hoje.getMonth();
const hide=()=>false;
const brl=v=>(v<0?'-':'')+'R$ '+Math.abs(v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
function diasNoMes(y,m){return new Date(y,m+1,0).getDate();}
function isoDe(y,m,d){return `${y}-${pad(m)}-${String(d).padStart(2,'0')}`;}
function diaPadrao(){const h=new Date();return (ano===h.getFullYear()&&cur===h.getMonth())?h.getDate():1;}
const ICO_LIXO='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/></svg>';
const ICO_OK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const fmtMoeda=v=>Number(v).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
function avisoCampo(el,msg){el.setCustomValidity(msg);el.reportValidity();el.focus();}
const monthKey=(y,m)=>y+'-'+m;
const CARTOES=[{id:'nu',nome:'Nubank',fecha:3,vence:10},{id:'it',nome:'Itaú',fecha:28,vence:5}];
/* no teste, "lançar" só mostra o resultado na tela */
const RESULT=[];
const yr=y=>({months:new Proxy({},{get:(t,m)=>({push:x=>RESULT.push({...x,onde:'Conta / dinheiro'})})}),keep:false});
function addCompra(o){RESULT.push({desc:o.desc,valor:o.valor,tipo:'Despesa',cat:o.cat,data:o.data,onde:'Cartão '+CARTOES.find(k=>k.id===o.cartao).nome+(o.n>1?' em '+o.n+'x':''),pago:true});}
function touch(){}
function render(){
  const box=document.getElementById('res'); if(!RESULT.length){box.innerHTML='';return;}
  box.innerHTML='<h2>Resultado do teste</h2><div class="note">Assim ficariam os lançamentos no app (nada foi gravado).</div><ul class="sj-lista">'+RESULT.map(x=>`<li><div><b>${esc(x.desc)}</b><div class="note">${esc(x.tipo)} · ${esc(x.cat)} · ${x.data.split('-').reverse().join('/')} · ${esc(x.onde)}${x.pago===false?' · a pagar':''}</div></div><span class="sj-v">${brl(x.valor)}</span></li>`).join('')+'</ul><button class="btn ghost" onclick="RESULT.length=0;render()">Limpar resultado</button>';
}
function showBanner(t){t=t.replace('adicionados pela voz','entendidos (teste: nada foi gravado)').replace('adicionado pela voz','entendido (teste: nada foi gravado)');const b=document.getElementById('banner');b.textContent=t;b.className='banner';}
function catPick(id,tipo,sel){
  sel=sel||cats(tipo)[0]||'Outros';
  return `<div class="catpick" data-tipo="${esc(tipo)}"><input type="hidden" id="${id}" value="${esc(sel)}">
    <button type="button" class="field cp-btn" aria-haspopup="listbox" aria-expanded="false"><span class="cp-txt">${esc(sel)}</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
    <div class="cp-menu" role="listbox" hidden></div></div>`;
}
function tipoPick(id,sel){
  return `<div class="catpick" data-kind="tipo"><input type="hidden" id="${id}" value="${esc(sel)}">
    <button type="button" class="field cp-btn" aria-haspopup="listbox" aria-expanded="false"><span class="cp-txt">${esc(sel)}</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
    <div class="cp-menu" role="listbox" hidden></div></div>`;
}
function cpMontar(box){
  if(box.dataset.kind==='tipo'){const atual=box.querySelector('input[type=hidden]').value;
    box.querySelector('.cp-menu').innerHTML=`<div class="cp-lista">${TIPOS.map(c=>`<button type="button" class="cp-opt ${c===atual?'on':''}" role="option" aria-selected="${c===atual}" data-cp="${esc(c)}"><span>${esc(c)}</span><span class="cp-ck">${c===atual?ICO_OK:''}</span></button>`).join('')}</div>`;return;}
  const tipo=box.dataset.tipo, atual=box.querySelector('input[type=hidden]').value, l=cats(tipo);
  const lista=l.concat(atual&&!l.includes(atual)?[atual]:[]);
  box.querySelector('.cp-menu').innerHTML=`<div class="cp-lista">${lista.map(c=>`<button type="button" class="cp-opt ${c===atual?'on':''}" role="option" aria-selected="${c===atual}" data-cp="${esc(c)}"><span>${esc(c)}</span><span class="cp-ck">${c===atual?ICO_OK:''}</span></button>`).join('')}</div>
    <div class="cp-nova"><button type="button" class="cp-addbtn">+ Nova categoria</button>
      <div class="cp-addrow" hidden><input class="field cp-addin" placeholder="Nome da categoria" maxlength="40" aria-label="Nome da nova categoria"><button type="button" class="btn cp-addok">Adicionar</button></div></div>`;
}
function cpPosicionar(box){
  const m=box.querySelector('.cp-menu'), l=m.querySelector('.cp-lista'); m.classList.remove('up'); l.style.maxHeight='';
  if(matchMedia('(max-width:640px)').matches) return;
  const r=box.querySelector('.cp-btn').getBoundingClientRect(), extra=m.offsetHeight-l.offsetHeight+20;
  const baixo=innerHeight-r.bottom-12, cima=r.top-12, cheio=m.offsetHeight+8;
  if(cheio>baixo&&cima>baixo) m.classList.add('up');
  const esp=(m.classList.contains('up')?cima:baixo)-extra;
  l.style.maxHeight=Math.max(120,Math.min(280,esp))+'px';
}
function cpFechar(exceto){document.querySelectorAll('.catpick .cp-menu:not([hidden])').forEach(m=>{if(m.parentElement===exceto)return;m.hidden=true;m.parentElement.querySelector('.cp-btn').setAttribute('aria-expanded','false');});}
function cpEscolher(box,c){const inp=box.querySelector('input[type=hidden]');inp.value=c;box.querySelector('.cp-txt').textContent=c;cpFechar();box.querySelector('.cp-btn').focus();inp.dispatchEvent(new Event('change',{bubbles:true}));}
function setCatPick(id,tipo,sel){const inp=document.getElementById(id);if(!inp)return;const box=inp.closest('.catpick');box.dataset.tipo=tipo;const l=cats(tipo);const v=sel&&l.includes(sel)?sel:(l[0]||'Outros');inp.value=v;box.querySelector('.cp-txt').textContent=v;}
function cpNova(box){
  const inp=box.querySelector('.cp-addin'), n=inp.value.trim(), tipo=box.dataset.tipo;
  if(!n){inp.focus();return;}
  const ex=cats(tipo).find(c=>c.toLowerCase()===n.toLowerCase());
  if(!ex){const st=settings(), e=Object.assign({},st.catsExtra), oc=Object.assign({},st.catsOcultas);
    if((oc[tipo]||[]).some(c=>c.toLowerCase()===n.toLowerCase())) oc[tipo]=oc[tipo].filter(c=>c.toLowerCase()!==n.toLowerCase()); else e[tipo]=[...(e[tipo]||[]),n];
    setSetting({catsExtra:e,catsOcultas:oc});}
  cpEscolher(box,ex||n); showBanner(ex?`A categoria "${ex}" já existia e foi escolhida.`:`Categoria "${n}" criada em ${tipo}. Ela também aparece em Ajustes → Categorias.`);
}
document.addEventListener('click',e=>{
  const box=e.target.closest&&e.target.closest('.catpick');
  if(!box){cpFechar();return;}
  if(e.target.closest('.cp-btn')){const m=box.querySelector('.cp-menu');const abrir=m.hidden;cpFechar(box);if(abrir){cpMontar(box);m.hidden=false;cpPosicionar(box);box.querySelector('.cp-btn').setAttribute('aria-expanded','true');const on=m.querySelector('.cp-opt.on')||m.querySelector('.cp-opt');on&&on.scrollIntoView({block:'nearest'});on&&on.focus();}else{m.hidden=true;box.querySelector('.cp-btn').setAttribute('aria-expanded','false');}return;}
  const o=e.target.closest('.cp-opt'); if(o){cpEscolher(box,o.dataset.cp);return;}
  if(e.target.closest('.cp-addbtn')){box.querySelector('.cp-addbtn').hidden=true;const r=box.querySelector('.cp-addrow');r.hidden=false;r.querySelector('input').focus();return;}
  if(e.target.closest('.cp-addok')){cpNova(box);return;}
},true);
document.addEventListener('keydown',e=>{
  const box=e.target.closest&&e.target.closest('.catpick'); if(!box) return;
  const m=box.querySelector('.cp-menu');
  if(e.key==='Enter'&&e.target.classList.contains('cp-addin')){e.preventDefault();e.stopImmediatePropagation();cpNova(box);return;}
  if(e.key==='Escape'&&!m.hidden){e.preventDefault();e.stopImmediatePropagation();cpFechar();box.querySelector('.cp-btn').focus();return;}
  if((e.key==='ArrowDown'||e.key==='ArrowUp')&&!m.hidden){const os=[...m.querySelectorAll('.cp-opt,.cp-addbtn:not([hidden])')];const i=os.indexOf(document.activeElement);const n=os[Math.max(0,Math.min(os.length-1,i+(e.key==='ArrowDown'?1:-1)))];if(n){e.preventDefault();n.focus();}}
},true);
const ICO_MIC='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
const VOZ_OK=!!(window.SpeechRecognition||window.webkitSpeechRecognition);
const NUM_UN={zero:0,um:1,uma:1,dois:2,duas:2,'três':3,tres:3,quatro:4,cinco:5,seis:6,sete:7,oito:8,nove:9,dez:10,onze:11,doze:12,treze:13,quatorze:14,catorze:14,quinze:15,dezesseis:16,dezessete:17,dezoito:18,dezenove:19,vinte:20,trinta:30,quarenta:40,cinquenta:50,sessenta:60,setenta:70,oitenta:80,noventa:90,cem:100,cento:100,duzentos:200,duzentas:200,trezentos:300,trezentas:300,quatrocentos:400,quatrocentas:400,quinhentos:500,quinhentas:500,seiscentos:600,seiscentas:600,setecentos:700,setecentas:700,oitocentos:800,oitocentas:800,novecentos:900,novecentas:900};
/* "trinta e cinco" → 35, "mil e duzentos" → 1200 (o Chrome quase sempre já escreve números, isto é um reforço) */
function numerosPorExtenso(t){
  const palavras=Object.keys(NUM_UN).concat(['mil']).sort((a,b)=>b.length-a.length).join('|');
  const re=new RegExp(`\\b(?:${palavras})(?:\\s+(?:e\\s+)?(?:${palavras}))*\\b`,'gi');
  return t.replace(re,m=>{
    const ws=m.toLowerCase().split(/\s+/).filter(w=>w!=='e'); let tot=0,parte=0;
    for(const w of ws){ if(w==='mil'){tot+=(parte||1)*1000;parte=0;} else parte+=NUM_UN[w]??0; }
    const n=tot+parte; return (ws.length===1&&/^(um|uma)$/.test(ws[0]))?m:String(n);
  });
}
function normalizarFala(t){
  t=' '+String(t||'').replace(/\s+/g,' ')+' ';
  t=numerosPorExtenso(t);
  t=t.replace(/(\d+)\s*reais\s*e\s*(\d{1,2})\s*centavos?/gi,(s,a,b)=>`${a},${b.padStart(2,'0')} reais`);
  t=t.replace(/(\d+)\s*(?:e|vírgula)\s*(\d{2})\s*(?=reais|$|\s)/gi,(s,a,b)=>`${a},${b} `);
  t=t.replace(/(\d)\.(\d{3})(?!\d)/g,'$1$2');            // 1.200 → 1200
  return t;
}
const RE_VALOR=/(?:r\$\s*)?(\d+(?:[.,]\d{1,2})?)(?:\s*(?:reais|real|conto|contos|pila))?/i;
const CAT_PALAVRAS=[
 ['Alimentação',/mercado|supermercado|padaria|p[ãa]o|restaurante|lanche|almo[çc]o|jantar|ifood|a[çc]ougue|feira|pizza|caf[ée]|comida|hortifr|sorvete|a[çc]a[ií]|marmita|bebida|cerveja/],
 ['Transporte',/uber|99|[ôo]nibus|metr[ôo]|passagem de [ôo]nibus|t[áa]xi/],
 ['Carro',/gasolina|combust[íi]vel|[áa]lcool|etanol|posto|oficina|mec[âa]nico|ipva|estacionamento|ped[áa]gio|lava.?jato|pneu|uber|99|t[áa]xi/],
 ['Saúde',/farm[áa]cia|rem[ée]dio|m[ée]dico|consulta|exame|dentista|plano de sa[úu]de|hospital|psic[óo]log/],
 ['Moradia',/aluguel|condom[íi]nio|conta de luz|energia|conta de [áa]gua|internet|g[áa]s|iptu|faxina|diarista/],
 ['Cuidados pessoais',/cabelo|cabeleireir|barbeir|manicure|unha|perfume|cosm[ée]tico|maquiagem|est[ée]tica/],
 ['Lazer e esporte',/academia|cinema|show|futebol|netflix|spotify|streaming|bar\b|balada|jogo|t[êe]nis|corrida|clube|passeio/],
 ['Família e presentes',/presente|anivers[áa]rio|filho|filha|esposa|marido|m[ãa]e\b|pai\b/],
 ['Oferta e doações',/oferta|d[íi]zimo|doa[çc][ãa]o|igreja/],
 ['Viagem',/viagem|hotel|pousada|passagem a[ée]rea|airbnb|voo/],
 ['Dívidas e parcelas',/parcela|empr[ée]stimo|financiamento|boleto atrasado/],
 ['Imprevistos',/conserto|imprevisto|multa|emerg[êe]ncia/]];
const RENDA_CAT=[['Salário',/sal[áa]rio/],['Comissão',/comiss[ãa]o|freela|freelance|bico|servi[çc]o/],['Férias',/f[ée]rias/],['Aluguel recebido',/aluguel/],['Restituição IR',/restitui[çc][ãa]o|imposto de renda/]];
const INV_CAT=[['Renda variável',/a[çc][õo]es|a[çc][ãa]o\b|bolsa|fii|fundo imobili|cripto|bitcoin/],['Reserva de emergência',/reserva|poupan[çc]a/],['Renda fixa',/tesouro|cdb|lci|lca|renda fixa|selic/]];
const SEM_L='(?<![\\p{L}\\p{N}])', FIM_L='(?![\\p{L}\\p{N}])';
const PALAVRAS_VAZIAS=new RegExp(SEM_L+'(gastei|gasto|paguei|pagar|pago|comprei|compra|comprar|recebi|receber|recebido|ganhei|investi|apliquei|guardei|foi|deu|custou|reais|real|conto|contos|pila|hoje|ontem|anteontem|agora|também|tambem|mais|que|eu|meu|minha|via|pelo|pela|cartão|cartao|crédito|credito|débito|debito|pix|dinheiro|vista|parcelado|parcelada|vezes|lança|lançar|anota|anotar|coloca|colocar|bota|botar|vou|tenho|falta|preciso)'+FIM_L,'giu');
const PREP_BORDA=new RegExp('^(?:(?:de|do|da|dos|das|no|na|nos|nas|em|com|por|pro|pra|para|o|a|os|as|um|uma|e|x)\\s+)+|(?:\\s+(?:de|do|da|dos|das|no|na|nos|nas|em|com|por|pro|pra|para|o|a|os|as|um|uma|e|x))+$','giu');
function catPorPalavra(tipo,txt){
  const lista=cats(tipo), t=txt.toLowerCase();
  const direta=lista.find(c=>c.length>3&&t.includes(c.toLowerCase())); if(direta) return direta;
  const tabela=tipo==='Renda'?RENDA_CAT:tipo==='Investimento'?INV_CAT:tipo==='Despesa'?CAT_PALAVRAS:[];
  for(const [c,re] of tabela) if(re.test(t)&&lista.includes(c)) return c;
  return tipo==='Renda'?(lista.includes('Outras entradas')?'Outras entradas':lista[0]):tipo==='Despesa'?(lista.includes('Outros')?'Outros':lista[0]):lista[0];
}
function dataFalada(t){
  const base=new Date(); let d=null;
  if(/anteontem/.test(t)){d=new Date(base);d.setDate(d.getDate()-2);}
  else if(/ontem/.test(t)){d=new Date(base);d.setDate(d.getDate()-1);}
  else{const m=/\bdia (\d{1,2})\b/.exec(t);if(m){const dia=Math.min(+m[1],diasNoMes(ano,cur));return isoDe(ano,cur,dia);}}
  if(d) return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  return isoDe(ano,cur,diaPadrao());
}
/* transforma a frase em itens: um item por valor falado */
function entenderFala(texto){
  const t=normalizarFala(texto);
  let partes=t.split(/(?<!\d),|,(?!\d)|;|\.\s|\s+e\s+|\s+mais\s+|\s+tamb[ée]m\s+|\s+depois\s+|\s+outra coisa\s+/i).map(s=>s.trim()).filter(Boolean);
  const tem=s=>RE_VALOR.test(s.replace(/\bdia \d{1,2}\b|\b\d{1,2}\s*(x|vezes)\b/gi,''));
  const blocos=[]; let pend='';
  partes.forEach(p=>{ if(tem(p)){blocos.push((pend?pend+' e ':'')+p);pend='';} else if(blocos.length&&!/^(gastei|paguei|comprei|recebi|ganhei|investi)/i.test(p)&&!pend) blocos[blocos.length-1]+=' e '+p; else pend=(pend?pend+' e ':'')+p; });
  if(pend&&blocos.length) blocos[blocos.length-1]+=' e '+pend;
  return blocos.map(b=>{
    const low=b.toLowerCase(), limpo=b.replace(/\bdia \d{1,2}\b|\b\d{1,2}\s*(x|vezes)\b/gi,' ');
    const mv=RE_VALOR.exec(limpo), valor=mv?parseBR(mv[1]):0;
    const tipo=/\b(recebi|ganhei|entrou|caiu|sal[áa]rio|freela|me pagaram|vou receber|receber)\b/.test(low)?(/reembols|me devolveu|me pagou de volta/.test(low)?'Reembolso':'Renda')
      :/\b(investi|apliquei|guardei|aporte|tesouro|cdb|a[çc][õo]es)\b/.test(low)?'Investimento':/reembols|me devolveu/.test(low)?'Reembolso':'Despesa';
    const card=tipo==='Despesa'?(CARTOES.find(k=>low.includes(k.nome.toLowerCase()))||(/cart[ãa]o|cr[ée]dito/.test(low)&&CARTOES.length?CARTOES[0]:null)):null;
    const mp=/(?:em|parcelad[oa] em)\s*(\d{1,2})\s*(?:x|vezes)\b/.exec(low);
    let desc=limpo.replace(RE_VALOR,' ').replace(PALAVRAS_VAZIAS,' ').replace(/r\$/gi,' ');
    CARTOES.forEach(k=>{desc=desc.replace(new RegExp(k.nome.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi'),' ');});
    desc=desc.replace(/[^\p{L}\p{N}\s\-]/gu,' ').replace(/\s+/g,' ').trim();
    for(let k=0;k<3;k++) desc=desc.replace(PREP_BORDA,'').trim();
    desc=desc?desc.charAt(0).toUpperCase()+desc.slice(1):(tipo==='Renda'?'Entrada':'Gasto');
    const pago=!/\b(vou pagar|a pagar|falta pagar|tenho que pagar|vence|vou receber|a receber)\b/.test(low);
    return {desc,valor,tipo,cat:catPorPalavra(tipo,low),data:dataFalada(low),onde:card?card.id:'',parc:mp?Math.min(24,+mp[1]):1,pago,orig:b.trim()};
  }).filter(x=>x.valor>0);
}
/* 1º passo: gravar (ou digitar) */
function janelaVoz(cardPadrao){
  const ant=document.activeElement, w=document.createElement('div'); w.className='modal-fundo';
  w.innerHTML=`<div class="modal modal-lista modal-voz" role="dialog" aria-modal="true" aria-labelledby="vzT">
    <div class="sj-top"><div><h2 id="vzT">Lançar falando</h2><div class="note">Ex.: "gastei 35 no mercado e 200 de gasolina no Nubank"</div></div><button type="button" class="sj-x" data-r="0" aria-label="Fechar">×</button></div>
    <button type="button" class="vz-mic" id="vzMic" aria-label="Começar a gravar">${ICO_MIC}</button>
    <div class="vz-st note" id="vzSt" role="status">${VOZ_OK?'Toque no microfone e fale. Pode falar vários lançamentos de uma vez.':'Este navegador não ouve áudio. Digite abaixo do jeito que você falaria (no celular, dá para usar o microfone do teclado).'}</div>
    <label class="vz-lab">O que eu entendi (dá para corrigir)<textarea class="field vz-txt" id="vzTxt" rows="3" placeholder="Ex.: mercado 35 reais e gasolina 200 no Nubank"></textarea></label>
    <div class="modal-bt"><button type="button" class="btn ghost" data-r="0">Cancelar</button><button type="button" class="btn" id="vzOk">Continuar</button></div></div>`;
  const q=i=>w.querySelector('#'+i);
  let rec=null, ouvindo=false, base='', parar=false, t0=0, relogio=null, ouviuAlgo=false, vigia=null, erroFinal='', tentativas=0, rapidas=0, inicioRec=0;
  const st=(txt,cls)=>{const e=q('vzSt');e.textContent=txt;e.className='vz-st note '+(cls||'');};
  const atualizaMic=()=>{const m=q('vzMic');m.classList.toggle('on',ouvindo);m.setAttribute('aria-label',ouvindo?'Parar de gravar':'Começar a gravar');};
  const DICA_TECLADO='Você pode digitar abaixo ou tocar no 🎤 do teclado do celular para ditar.';
  const MSG_ERRO={'not-allowed':'O navegador não deixou usar o microfone. Libere o microfone para este site nas configurações. '+DICA_TECLADO,
    'service-not-allowed':'Este navegador não oferece o reconhecimento de voz aqui. '+DICA_TECLADO,
    'audio-capture':'Não encontrei o microfone do aparelho. '+DICA_TECLADO,
    'network':'O reconhecimento de voz precisa de internet e não conseguiu se conectar. '+DICA_TECLADO,
    'language-not-supported':'O reconhecimento de voz em português não está disponível neste navegador. '+DICA_TECLADO,
    'sem-resposta':'O microfone ligou, mas o reconhecimento de voz não respondeu neste navegador. Abra o app pelo Chrome do celular. '+DICA_TECLADO};
  function encerrar(msg,cls){ouvindo=false;parar=true;clearInterval(relogio);clearTimeout(vigia);atualizaMic();
    if(msg) st(msg,cls); else st(q('vzTxt').value.trim()?'Pronto. Confira o texto e toque em Continuar.':'Não ouvi nada. Toque no microfone e fale de novo.');}
  function iniciar(){
    if(!VOZ_OK){st('Este navegador não ouve áudio. '+DICA_TECLADO,'err');q('vzTxt').focus();return;}
    const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
    try{rec=new SR();}catch(_){encerrar(MSG_ERRO['service-not-allowed'],'err');return;}
    rec.lang='pt-BR'; rec.continuous=true; rec.interimResults=true; rec.maxAlternatives=1;
    parar=false; erroFinal=''; ouviuAlgo=false; tentativas=0; rapidas=0; base=q('vzTxt').value.trim();
    rec.onaudiostart=()=>{ouviuAlgo=ouviuAlgo||false;};
    rec.onresult=e=>{ouviuAlgo=true;clearTimeout(vigia);let fin='',tmp='';for(let i=0;i<e.results.length;i++){const r=e.results[i];(r.isFinal?(fin+=r[0].transcript+' '):(tmp+=r[0].transcript));}
      q('vzTxt').value=((base?base+' ':'')+fin+tmp).replace(/\s+/g,' ').trim();};
    rec.onerror=e=>{console.log('[voz] erro',e.error);
      if(e.error==='no-speech'||e.error==='aborted') return;            // trata no onend
      erroFinal=e.error;};
    rec.onend=()=>{console.log('[voz] fim; ouviu:',ouviuAlgo,'erro:',erroFinal);
      if(!ouvindo) return;                                               // já encerrado (botão, vigia ou erro)
      if(!ouviuAlgo&&Date.now()-inicioRec<1500&&++rapidas>=3){encerrar(MSG_ERRO['sem-resposta'],'err');return;}   // para logo depois de começar, sem texto: o navegador não reconhece
      if(erroFinal){encerrar(MSG_ERRO[erroFinal]||('O reconhecimento de voz parou ('+erroFinal+'). '+DICA_TECLADO),'err');return;}
      if(!parar&&ouvindo&&tentativas<20){                                // o Chrome para sozinho após um silêncio: continua ouvindo
        tentativas++; base=q('vzTxt').value.trim();
        try{inicioRec=Date.now();rec.start();return;}catch(_){}}
      if(!parar&&!ouviuAlgo&&!q('vzTxt').value.trim()){encerrar(MSG_ERRO['sem-resposta'],'err');return;}
      encerrar();};
    try{inicioRec=Date.now();rec.start();}catch(err){console.log('[voz] start falhou',err);encerrar(MSG_ERRO['service-not-allowed'],'err');return;}
    ouvindo=true;atualizaMic();t0=Date.now();
    const tique=()=>{const s=Math.floor((Date.now()-t0)/1000);st(`Ouvindo… ${Math.floor(s/60)}:${String(s%60).padStart(2,'0')} · toque no microfone quando terminar.`,'on');};
    tique(); relogio=setInterval(tique,1000);
    vigia=setTimeout(()=>{if(ouvindo&&!ouviuAlgo){encerrar(MSG_ERRO['sem-resposta'],'err');try{rec.abort();}catch(_){}}},9000);   // 9 s sem nenhum texto: o navegador não está reconhecendo
  }
  function pararGravacao(){if(!ouvindo&&!rec)return;parar=true;clearTimeout(vigia);ouvindo=false;try{rec&&rec.stop();}catch(_){}
clearInterval(relogio);atualizaMic();
    if(!/err/.test(q('vzSt').className)) st(q('vzTxt').value.trim()?'Pronto. Confira o texto e toque em Continuar.':'Toque no microfone e fale.');}
  const fim=()=>{pararGravacao();document.removeEventListener('keydown',tecla,true);w.remove();ant&&ant.focus&&ant.isConnected&&ant.focus();};
  const tecla=e=>{if(e.key==='Escape'){e.preventDefault();fim();}};
  q('vzMic').addEventListener('click',()=>ouvindo?pararGravacao():iniciar());
  q('vzOk').addEventListener('click',()=>{pararGravacao();const txt=q('vzTxt').value.trim();
    if(!txt){st('Fale ou digite pelo menos um lançamento.','err');return;}
    const itens=entenderFala(txt);
    if(!itens.length){st('Não achei nenhum valor. Diga quanto foi, por exemplo: "mercado 35 reais".','err');q('vzTxt').focus();return;}
    if(cardPadrao) itens.forEach(x=>{if(x.tipo==='Despesa'&&!x.onde)x.onde=cardPadrao;});
    fim(); janelaConferir(itens,txt);});
  w.addEventListener('click',e=>{if(e.target.closest('[data-r]')||e.target===w)fim();});
  document.addEventListener('keydown',tecla,true);
  document.body.appendChild(w);
  if(VOZ_OK) iniciar(); else q('vzTxt').focus();
}
/* 2º passo: conferir os itens entendidos e lançar */
function janelaConferir(itens,falado){
  const ant=document.activeElement, w=document.createElement('div'); w.className='modal-fundo';
  let seq=0;
  const ondeOpts=(sel,tipo)=>`<option value="">Conta / dinheiro</option>${tipo==='Despesa'?CARTOES.map(k=>`<option value="${esc(k.id)}" ${k.id===sel?'selected':''}>Cartão ${esc(k.nome)}</option>`).join(''):''}`;
  const card=x=>{const i=seq++;return `<div class="vz-item" data-vi="${i}">
      <div class="vz-ih"><span class="vz-n"></span><button type="button" class="vz-del" data-vdel="${i}" aria-label="Tirar este item" title="Tirar este item">${ICO_LIXO}</button></div>
      <div class="ed-grid">
        <label class="ed-full">Descrição<input class="field" data-k="desc" value="${esc(x.desc)}"></label>
        <label>Valor (R$)<input class="field" data-k="valor" inputmode="decimal" autocomplete="off" value="${x.valor?fmtMoeda(x.valor):''}" placeholder="0,00"></label>
        <label>Data<input class="field" type="date" data-k="data" value="${x.data}"></label>
        <div class="ed-lab">Tipo${tipoPick('vT'+i,x.tipo)}</div>
        <div class="ed-lab">Categoria${catPick('vC'+i,x.tipo,x.cat)}</div>
        <label>Onde<select class="field" data-k="onde">${ondeOpts(x.onde,x.tipo)}</select></label>
        <label class="vz-parc" ${x.onde?'':'hidden'}>Parcelas<select class="field" data-k="parc">${Array.from({length:24},(_,n)=>`<option value="${n+1}" ${n+1===x.parc?'selected':''}>${n===0?'À vista':(n+1)+'x'}</option>`).join('')}</select></label>
        <label class="ed-chk vz-pago" ${x.onde?'hidden':''}><input type="checkbox" data-k="pago" ${x.pago?'checked':''}> <span>${ENTRADA.has(x.tipo)?'Já recebido':'Já pago'}</span></label>
      </div>
      ${x.orig?`<div class="note vz-orig">Você disse: "${esc(x.orig)}"</div>`:''}</div>`;};
  w.innerHTML=`<form class="modal modal-lista modal-edit modal-conf" role="dialog" aria-modal="true" aria-labelledby="vcT" novalidate>
    <div class="sj-top"><div><h2 id="vcT"></h2><div class="note">Confira antes de lançar. Toque em qualquer campo para corrigir.</div></div><button type="button" class="sj-x" data-r="0" aria-label="Fechar">×</button></div>
    <div class="vz-lista">${itens.map(card).join('')}</div>
    <button type="button" class="btn ghost vz-add" data-vadd="1">+ Adicionar item</button>
    <div class="vz-tot"><span>Saldo dos itens</span><b id="vcTot"></b></div>
    <div class="modal-bt"><button type="button" class="btn ghost" data-r="0">Cancelar</button><button type="submit" class="btn" id="vcOk"></button></div></form>`;
  const lista=w.querySelector('.vz-lista');
  const ler=el=>{const g=k=>el.querySelector(`[data-k="${k}"]`);const i=el.dataset.vi;
    return {el,desc:g('desc').value.trim(),valor:parseBR(g('valor').value),data:g('data').value,tipo:w.querySelector('#vT'+i).value,cat:w.querySelector('#vC'+i).value,onde:g('onde').value,parc:+g('parc').value||1,pago:g('pago').checked};};
  const resumo=()=>{const its=[...lista.querySelectorAll('.vz-item')];its.forEach((el,n)=>{el.querySelector('.vz-n').textContent=`Item ${n+1}`;});
    const n=its.length;w.querySelector('#vcT').textContent=n?`Entendi ${n} ${n===1?'lançamento':'lançamentos'}`:'Nenhum item';
    w.querySelector('#vcOk').textContent=n===1?'Lançar 1 item':`Lançar ${n} itens`;w.querySelector('#vcOk').disabled=!n;
    const s=its.map(ler).reduce((a,x)=>a+(ENTRADA.has(x.tipo)?x.valor:-x.valor),0);const tt=w.querySelector('#vcTot');tt.textContent=(s>0?'+':'')+brl(s);tt.className=s<0?'neg':'pos';};
  const fim=()=>{document.removeEventListener('keydown',tecla,true);w.remove();ant&&ant.focus&&ant.isConnected&&ant.focus();};
  const tecla=e=>{if(e.key==='Escape'&&!e.defaultPrevented){e.preventDefault();fim();}};
  w.addEventListener('input',resumo);
  w.addEventListener('change',e=>{const it=e.target.closest('.vz-item');if(!it){resumo();return;}const i=it.dataset.vi;
    if(e.target.id==='vT'+i){const t=e.target.value;setCatPick('vC'+i,t,w.querySelector('#vC'+i).value);const o=it.querySelector('[data-k="onde"]');const v=t==='Despesa'?o.value:'';o.innerHTML=ondeOpts(v,t);it.querySelector('.vz-pago span').textContent=ENTRADA.has(t)?'Já recebido':'Já pago';}
    const onde=it.querySelector('[data-k="onde"]').value;it.querySelector('.vz-parc').hidden=!onde;it.querySelector('.vz-pago').hidden=!!onde;resumo();});
  w.addEventListener('focusout',e=>{if(e.target.dataset&&e.target.dataset.k==='valor'&&e.target.value){const n=parseBR(e.target.value);e.target.value=n?fmtMoeda(n):'';}});
  w.addEventListener('click',e=>{
    const d=e.target.closest('[data-vdel]'); if(d){d.closest('.vz-item').remove();resumo();return;}
    if(e.target.closest('[data-vadd]')){lista.insertAdjacentHTML('beforeend',card({desc:'',valor:0,tipo:'Despesa',cat:cats('Despesa')[0],data:isoDe(ano,cur,diaPadrao()),onde:'',parc:1,pago:true,orig:''}));resumo();lista.lastElementChild.querySelector('[data-k="desc"]').focus();return;}
    if(e.target.closest('[data-r]')||e.target===w)fim();});
  w.querySelector('form').addEventListener('submit',e=>{e.preventDefault();
    const its=[...lista.querySelectorAll('.vz-item')].map(ler);
    for(const x of its){
      if(!x.desc){avisoCampo(x.el.querySelector('[data-k="desc"]'),'Escreva uma descrição (ex.: Mercado).');return;}
      if(!(x.valor>0)){avisoCampo(x.el.querySelector('[data-k="valor"]'),'Digite um valor maior que zero (ex.: 35,00).');return;}
      if(!/^\d{4}-\d\d-\d\d$/.test(x.data)){avisoCampo(x.el.querySelector('[data-k="data"]'),'Escolha a data no calendário.');return;}}
    const keys=new Set(); let nc=0, nm=0;
    its.forEach(x=>{
      if(x.onde&&x.tipo==='Despesa'&&CARTOES.some(k=>k.id===x.onde)){addCompra({cartao:x.onde,data:x.data,desc:x.desc,cat:x.cat,valor:x.valor,n:x.parc,terceiro:false,quem:'',sep:false});nc++;return;}
      const y=+x.data.slice(0,4), m=+x.data.slice(5,7)-1;
      yr(y).months[m].push({id:uid(),data:x.data,desc:x.desc,tipo:x.tipo,cat:x.cat,valor:x.valor,pago:x.pago}); yr(y).keep=true; keys.add(monthKey(y,m)); nm++;});
    keys.forEach(touch); fim(); render();
    showBanner(`${its.length} ${its.length===1?'lançamento adicionado':'lançamentos adicionados'} pela voz${nc?` (${nc} no cartão)`:''}.`);});
  document.addEventListener('keydown',tecla,true);
  document.body.appendChild(w); resumo(); w.querySelector('#vcOk').focus();
}
document.getElementById('falar').addEventListener('click',()=>janelaVoz(''));
document.getElementById('info').textContent=VOZ_OK?'Este navegador tem reconhecimento de voz. Toque em "Falar" e permita o microfone quando o Chrome pedir.':'Este navegador não tem reconhecimento de voz. Abra este link no Chrome do celular.';
