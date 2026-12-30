'use strict';
/* ============================================================
   Meu Bolso — app pessoal de finanças (PWA)
   Dados: guardados no aparelho (localStorage) e sincronizados com o
   Supabase do app. Cada pessoa entra com a própria conta (e-mail e senha).
   ============================================================ */

const MES=['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
const MESL=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const TIPOS=['Despesa','Investimento','Reembolso','Renda','Transferência','Vale (benefício)']; /* ordem alfabética */
const CATS_PADRAO={
 'Renda':['Salário','Comissão','Aluguel recebido','Férias','Restituição IR','Outras entradas'],
 'Reembolso':['Reembolso'],
 'Transferência':['Saldo do mês anterior','Saldo separado','Resgate da reserva'],
 'Despesa':['Moradia','Financiamento','Carro','Cartão de crédito','Alimentação','Saúde','Dívidas e parcelas','Cuidados pessoais','Família e presentes','Lazer e esporte','Oferta e doações','Viagem','Imprevistos','Outros'],
 'Investimento':['Renda fixa','Renda variável','Reserva de emergência'],
 'Vale (benefício)':['Vale alimentação']};
const ENTRADA=new Set(['Renda','Reembolso','Transferência']);
const recebe=t=>ENTRADA.has(t)||t==='Vale (benefício)'; /* rótulo Recebido / A receber */
const ORD={'Renda':0,'Vale (benefício)':1,'Reembolso':2,'Transferência':3,'Despesa':4,'Investimento':5};
const CORES={
  floresta:{nome:'Verde floresta',l:['#1f5c46','#e3efe9'],d:['#6cc39b','#1f3229']},
  esmeralda:{nome:'Esmeralda',l:['#0f7a5a','#dcf3ea'],d:['#4fd1a5','#123329']},
  petroleo:{nome:'Azul petróleo',l:['#1b5e78','#e0eef4'],d:['#6cbcd9','#16303a']},
  oliva:{nome:'Oliva',l:['#55621f','#eef1dd'],d:['#b5c46a','#2b2f1a']},
  grafite:{nome:'Grafite',l:['#2f3a36','#e8ebea'],d:['#b9c6c0','#262d2a']},
  vinho:{nome:'Vinho',l:['#7a2342','#f6e3ea'],d:['#e48aa8','#3a1c27']}};

/* ---------- armazenamento local ---------- */
const TESTE=/\/teste\//.test(location.pathname);   // página de teste: dados separados, e nada pessoal sobe para a nuvem
const LS=TESTE?'fin.teste.':'fin.v1.';
function lsGet(k,def){try{const v=localStorage.getItem(LS+k);return v==null?def:JSON.parse(v);}catch(e){return def;}}
function lsSet(k,v){try{localStorage.setItem(LS+k,JSON.stringify(v));return true;}catch(e){showBanner('O aparelho não deixou salvar os dados. Verifique se o navegador não está no modo anônimo.',true);return false;}}
// docs: { key: {data, t (ms da última alteração), dirty} }
let DOCS=lsGet('docs',{});
let AUTH=lsGet('auth',null);       // {email, access_token, refresh_token, expires_at, user_id}
/* Servidor do app. O endereço e a chave PÚBLICA podem ficar no código (são feitos para isso):
   quem protege os dados é o login de cada pessoa + as regras (RLS) da tabela no Supabase. */
const SB_URL='https://qzzobwvyhjncjcpkeini.supabase.co';
const SB_KEY='sb_publishable_KNBSBERGxml7mU3qij7MWg_JaM7DaN2';
let LAST_SYNC=lsGet('lastSync',0);
function saveDocs(){lsSet('docs',DOCS);}

const today=new Date(), HOJE_ANO=today.getFullYear();
const pad=m=>String(m+1).padStart(2,'0');
const monthKey=(y,m)=>`y${y}m${pad(m)}`;
const cfgKey=y=>`y${y}config`;
const ccKey=(y,m)=>`y${y}m${pad(m)}cc`;
function parseKey(k){let r=/^y(\d{4})m(\d\d)$/.exec(k);if(r)return{y:+r[1],m:+r[2]-1};r=/^y(\d{4})m(\d\d)cc$/.exec(k);if(r)return{y:+r[1],m:+r[2]-1,cc:true};r=/^y(\d{4})config$/.exec(k);if(r)return{y:+r[1],cfg:true};if(k==='settings')return{settings:true};if(k==='cartoes')return{cartoes:true};if(k==='metas')return{metas:true};return null;}
const PREVIEW=!!window.__PREVIEW;

const SET_PADRAO={nome:'',cor:'floresta',tema:'sistema',ocultar:false,catsExtra:{},catsOcultas:{},catsRenomeadas:{}};
function settings(){return Object.assign({},SET_PADRAO,(DOCS.settings||{}).data||{});}
const CAT_FIM=new Set(['Outros','Outras entradas']);
function ordCat(a,b){return (CAT_FIM.has(a)-CAT_FIM.has(b))||a.localeCompare(b,'pt-BR',{sensitivity:'base'});}
function cats(tipo){const s=settings();const base=(CATS_PADRAO[tipo]||[]).filter(c=>!(s.catsOcultas[tipo]||[]).includes(c));return base.concat((s.catsExtra[tipo]||[]).filter(c=>!base.includes(c))).sort(ordCat);}
/* categoria renomeada: o nome antigo aponta para o novo (usado no "Lançar falando") */
function catAtual(tipo,c){const m=(settings().catsRenomeadas||{})[tipo]||{};let n=c,i=0;while(m[n]&&i++<10)n=m[n];return n;}

/* anos em memória, montados a partir de DOCS */
const Y={};
let CARTOES=[], METAS=[];
function emptyCC(){return {compras:[],faturas:{}};}
function emptyYear(y){const p=Y[y-1]||Y[y+1];return {cc:Array.from({length:12},emptyCC),months:Array.from({length:12},()=>[]),config:{meta:p?Number(p.config.meta)||0:0,plan:Array(12).fill(0),bancos:p?[...p.config.bancos]:[],patrimonio:{}},keep:false};}
function yr(y){return Y[y]||(Y[y]=emptyYear(y));}
function hydrate(){
  for(const k in Y) delete Y[k];
  CARTOES=((DOCS.cartoes||{}).data||{}).lista||[];
  METAS=((DOCS.metas||{}).data||{}).lista||[];
  for(const k in DOCS){const p=parseKey(k);if(!p||p.settings||p.cartoes||p.metas)continue;const Yy=yr(p.y),d=DOCS[k].data||{};
    if(p.cc){Yy.cc[p.m]={compras:Array.isArray(d.compras)?d.compras:[],faturas:d.faturas||{}};}
    else if(p.cfg){Yy.config={meta:Number(d.meta)||0,plan:d.plan||Array(12).fill(0),bancos:d.bancos||[],patrimonio:d.patrimonio||{}};Yy.keep=true;}
    else Yy.months[p.m]=Array.isArray(d.items)?d.items:[];}
}
function hasData(){return Object.keys(DOCS).some(k=>k!=='settings');}
function anosComDados(){return Object.keys(Y).map(Number).filter(y=>Y[y].keep||Y[y].months.some(a=>a.length)||Y[y].cc.some(c=>c.compras.length)).sort();}

/* gravar uma alteração: atualiza o doc local, marca para sincronizar */
function touch(k){
  const p=parseKey(k); let data;
  if(p.settings) data=(DOCS.settings||{}).data||{};
  else if(p.cartoes) data={lista:CARTOES};
  else if(p.metas) data={lista:METAS};
  else if(p.cc){const c=yr(p.y).cc[p.m]; data={ano:p.y,mes:p.m+1,compras:c.compras,faturas:c.faturas};}
  else{const Yy=yr(p.y); data=p.cfg?Yy.config:{ano:p.y,mes:p.m+1,items:Yy.months[p.m]};}
  DOCS[k]={data:JSON.parse(JSON.stringify(data)),t:Date.now(),dirty:true};
  saveDocs(); scheduleSync();
}
function setSetting(patch){DOCS.settings={data:Object.assign(settings(),patch),t:Date.now(),dirty:true};saveDocs();scheduleSync();applyLook();}

/* ---------- estado de tela ---------- */
hydrate();
let ano=(()=>{const a=anosComDados();return a.includes(HOJE_ANO)||!a.length?HOJE_ANO:(a.filter(y=>y<=HOJE_ANO).pop()||a[0]);})();
let S=yr(ano), cur=ano===HOJE_ANO?today.getMonth():0, tab='mes', charts={};
function setAno(y){ano=y;S=yr(y);cur=y===HOJE_ANO?today.getMonth():0;render();}

/* ---------- formatação ---------- */
const hide=()=>settings().ocultar;
const brl=v=>hide()?'R$ •••••':(v<0?'-':'')+'R$ '+Math.abs(v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
const brl0=v=>hide()?'R$ •••':(v<0?'-':'')+'R$ '+Math.abs(v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}); /* sempre com centavos (antes arredondava) */
const pct=v=>(isFinite(v)?(v*100).toLocaleString('pt-BR',{maximumFractionDigits:1}):'0')+'%';
function parseBR(s){if(typeof s==='number')return s;s=String(s||'').replace(/R\$|\s/g,'');if(!s)return 0;if(s.includes(','))s=s.replace(/\./g,'').replace(',','.');else if(/^-?\d{1,3}(\.\d{3})+$/.test(s))s=s.replace(/\./g,'');const n=parseFloat(s);return isFinite(n)?Math.round(n*100)/100:0;}
const fmtIn=v=>v==null||v===''?'':hide()?'•••':Number(v).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const uid=()=>(crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2)).replace(/-/g,'').slice(0,12);

/* lançamentos do mês + itens gerados pelas faturas dos cartões (cada compra conta uma vez, na sua categoria) */
/* "Já separei o dinheiro": a compra conta como despesa no mês em que foi feita (o dinheiro já saiu), e não pesa no mês da fatura */
function anoDe(Yy){for(const k in Y)if(Y[k]===Yy)return +k;return ano;}
function separadasNoMes(y,m){const pre=`${y}-${pad(m)}`,out=[];cadaCompra((x,yy,mm)=>{if(x.sep&&x.data&&x.data.slice(0,7)===pre){const v=cents((Number(x.valor)||0)-guardado(x));if(v>0)out.push({...x,valor:v,_fy:yy,_fm:mm});}});return out;}
/* quanto de uma compra no cartão volta como reembolso: a compra toda, ou só a parte informada (rv) */
function infoReemb(quem,rv,tot,n){
  if(hide()) return '';
  const pc=n>1?` O reembolso é dividido entre as ${n} parcelas.`:'';
  if(!(rv>0)) return tot>0?`${esc(quem)} vai pagar a <b>compra toda</b> (${brl(tot)}).${pc}`:`${esc(quem)} vai pagar a compra toda.${pc}`;
  if(tot>0&&rv>tot+0.004) return `<span class="neg">O reembolso (${brl(rv)}) é maior que a compra (${brl(tot)}).</span>`;
  if(tot>0&&rv>=tot-0.004) return `Esse é o valor da compra toda. Pode deixar o campo em branco.`;
  return `<b>Reembolso parcial:</b> ${esc(quem)} paga ${brl(rv)}${tot>0?` e você fica com ${brl(tot-rv)}`:''}.${pc}`;
}
/* reembolso recebido e "guardado para a fatura" (caixinha ou conta do cartão): não entra no saldo da conta
   e, na hora da fatura, essa parte também não sai dela. A pessoa escolhe ao marcar como recebido. */
const cents=v=>Math.round(v*100)/100;
function guardado(x){return x&&x.terceiro&&x.recebido&&x.guard?vReemb(x):0;}
const cartaoSepara=id=>CARTOES.some(k=>k.id===id&&k.separa);
/* Separado / Não separado. Compra que outra pessoa já pagou inteira: guarda o dinheiro dela, sem tirar do saldo de novo */
function alternaSep(x){if(x.guard&&x.recebido&&cents(x.valor-guardado(x))<=0)delete x.guard;else if(x.terceiro&&x.recebido&&!x.sep&&!x.guard&&vReemb(x)>=x.valor-0.004)x.guard=true;else if(x.sep)delete x.sep;else x.sep=true;}
/* aviso da reserva: o que falta separar é só a parte da própria pessoa; o que os outros devolvem aparece à parte */
function avisoReserva(f,id){const L=S.cc[cur].compras.filter(x=>x.cartao===id&&x.terceiro&&!x.sep&&!guardado(x)),soma=l=>cents(l.reduce((a,x)=>a+vReemb(x),0)),nomes=l=>[...new Set(l.map(x=>x.quem||'outra pessoa'))].map(esc).join(' e ');
  const rec=L.filter(x=>x.recebido),pen=L.filter(x=>!x.recebido),vr=soma(rec),vp=soma(pen),meu=cents(f.total-f.sep-vr-vp);
  return `<div class="note">${meu>0.004?`Faltam ${brl(meu)} sem separar · essa parte é despesa de ${MESL[cur]}`:vr||vp?'A sua parte já está toda separada':'Fatura toda coberta pelo dinheiro separado'}</div>${vp?`<div class="note">${brl(vp)} a receber de ${nomes(pen)}</div>`:''}${vr?`<button type="button" class="rsv-g" data-act="guardarreemb" data-card="${esc(id)}">${ICO_COFRE}<span>${nomes(rec)} ${new Set(rec.map(x=>x.quem)).size>1?'já devolveram':'já devolveu'} ${brl(vr)}, que está no saldo. <u>Guardar para a fatura</u></span></button>`:''}`;}
const naCaixinha=x=>x.sep?Number(x.valor)||0:guardado(x);
function vReemb(x){if(!x||!x.terceiro)return 0;const v=Number(x.valor)||0;return x.rv!=null?Math.min(Number(x.rv)||0,v):v;}
/* divide o reembolso total entre as parcelas da compra, na mesma proporção dos valores */
function repartirReemb(lista,total){const soma=lista.reduce((a,z)=>a+(Number(z.valor)||0),0);
  if(!(total>0)||total>=soma-0.004){lista.forEach(z=>delete z.rv);return;}
  let resto=Math.round(total*100);lista.forEach((z,i)=>{const c=i===lista.length-1?resto:Math.round((Number(z.valor)||0)/soma*total*100);z.rv=c/100;resto-=c;});}
function ccItems(m,Yy){Yy=Yy||S;const c=Yy.cc[m];const out=[];separadasNoMes(anoDe(Yy),m).forEach(x=>out.push({tipo:'Despesa',cat:x.cat,valor:x.valor,pago:true,_cc:1,_sep:1}));c.compras.forEach(x=>{const g=guardado(x),v=g?cents((Number(x.valor)||0)-g):x.valor;if(!x.sep&&(v>0||!g))out.push({tipo:'Despesa',cat:x.cat,valor:v,pago:!!(c.faturas[x.cartao]||{}).pago,_cc:1});if(g)out.push({tipo:'Despesa',cat:x.cat,valor:g,pago:true,_cc:1});if(x.terceiro)out.push({tipo:'Reembolso',cat:'Reembolso',valor:vReemb(x),pago:!!x.recebido,_cc:1});});return out;}
function allItems(m,Yy){return (Yy||S).months[m].concat(ccItems(m,Yy));}
function sum(m,fn,Yy){return allItems(m,Yy).reduce((a,x)=>a+(fn(x)?Number(x.valor)||0:0),0);}
/* saldo do mês com o que já foi marcado: entradas recebidas − despesas e investimentos pagos (vale à parte) */
function saldoMes(m,Yy){
  const ok=(f)=>sum(m,f,Yy), saida=x=>x.tipo==='Despesa'||x.tipo==='Investimento';
  const entrou=ok(x=>ENTRADA.has(x.tipo)&&x.pago), saiu=ok(x=>saida(x)&&x.pago);
  const vaiEntrar=ok(x=>ENTRADA.has(x.tipo)&&!x.pago), vaiSair=ok(x=>saida(x)&&!x.pago);
  return {entrou,saiu,saldo:entrou-saiu,vale:ok(x=>x.tipo==='Vale (benefício)'&&x.pago),valePend:ok(x=>x.tipo==='Vale (benefício)'&&!x.pago),
    vaiEntrar,vaiSair,fim:entrou-saiu+vaiEntrar-vaiSair};
}
function calc(m,Yy){
  const t=tp=>sum(m,x=>x.tipo===tp,Yy);
  const renda=t('Renda'),reemb=t('Reembolso'),transf=t('Transferência'),desp=t('Despesa'),inv=t('Investimento');
  const entr=renda+reemb+transf,greal=desp-reemb;
  return {renda,reemb,transf,desp,inv,entr,greal,sobra:entr-desp-inv,pend:sum(m,x=>x.tipo==='Despesa'&&!x.pago,Yy),
    invPago:sum(m,x=>x.tipo==='Investimento'&&x.pago,Yy),vale:t('Vale (benefício)'),
    recPend:sum(m,x=>ENTRADA.has(x.tipo)&&!x.pago,Yy),taxa:renda?inv/renda:0,n:(Yy||S).months[m].length+(Yy||S).cc[m].compras.length};
}

/* ---------- aparência ---------- */
function applyLook(){
  const s=settings(), root=document.documentElement;
  if(s.tema==='claro') root.setAttribute('data-theme','light'); else if(s.tema==='escuro') root.setAttribute('data-theme','dark'); else root.removeAttribute('data-theme');
  const dark=s.tema==='escuro'||(s.tema==='sistema'&&matchMedia('(prefers-color-scheme: dark)').matches);
  const c=CORES[s.cor]||CORES.floresta, [a,soft]=dark?c.d:c.l;
  root.style.setProperty('--accent',a); root.style.setProperty('--accent-soft',soft); root.style.setProperty('--c1',a); root.style.setProperty('--brand',c.l[0]);
  const tc=document.querySelector('meta[name="theme-color"]'); if(tc) tc.content=dark?'#111714':c.l[0];
  document.getElementById('eye').innerHTML=s.ocultar
    ?'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6C3.9 8.4 2 12 2 12s4 7 10 7a9.8 9.8 0 0 0 5.4-1.6"/></svg>'
    :'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  document.getElementById('eye').title=s.ocultar?'Mostrar valores':'Esconder valores';
  const tb=document.getElementById('tema'); if(tb){
    tb.classList.toggle('escuro',dark);
    tb.innerHTML=`<span class="tm-ico tm-sol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6"/></svg></span><span class="tm-ico tm-lua" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 14.2A8.5 8.5 0 1 1 9.8 3.5a6.8 6.8 0 0 0 10.7 10.7z"/></svg></span>`;
    tb.title=dark?'Mudar para o tema claro':'Mudar para o tema escuro'; tb.setAttribute('aria-label',tb.title); tb.setAttribute('aria-pressed',String(dark));}
}
function temaEscuroAtivo(){const s=settings();return s.tema==='escuro'||(s.tema==='sistema'&&matchMedia('(prefers-color-scheme: dark)').matches);}
/* troca claro/escuro com um círculo que se abre a partir do botão (quando o navegador permite) */
function trocarTema(btn){
  const novo=temaEscuroAtivo()?'claro':'escuro', mudar=()=>{setSetting({tema:novo});render();};
  const calmo=matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(!document.startViewTransition||calmo){document.documentElement.classList.add('tema-fade');mudar();setTimeout(()=>document.documentElement.classList.remove('tema-fade'),400);return;}
  const r=btn.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height/2, raio=Math.hypot(Math.max(x,innerWidth-x),Math.max(y,innerHeight-y));
  const vt=document.startViewTransition(mudar);
  vt.ready.then(()=>{document.documentElement.animate({clipPath:[`circle(0px at ${x}px ${y}px)`,`circle(${raio}px at ${x}px ${y}px)`]},{duration:550,easing:'cubic-bezier(.4,0,.2,1)',pseudoElement:'::view-transition-new(root)'});}).catch(()=>{});
}

/* ---------- status / avisos ---------- */
function setStatus(c,t){document.getElementById('dot').className='dot '+c;document.getElementById('statusTxt').textContent=t;}
let BANNER_T=0;
function showBanner(t,err){const b=document.getElementById('banner');b.textContent=t;b.className='banner'+(err?' err':'');clearTimeout(BANNER_T);if(!err)BANNER_T=setTimeout(()=>{if(b.textContent===t)b.className='banner hidden';},6000);}
function hideBanner(){document.getElementById('banner').className='banner hidden';}

/* ============================================================
   Sincronização com Supabase (REST, sem bibliotecas)
   Tabela: fin_docs(user_id, key, data jsonb, updated_at)
   ============================================================ */
let syncT=null, syncing=false, syncAgain=false, tkIndo=null;
let pendeFora=()=>false;     // a gestão conjunta avisa aqui se ainda tem algo a enviar
/* janela aberta ou campo em uso: enviar pode, mas trocar os dados da tela agora perderia o que está sendo digitado */
const ocupado=()=>{const a=document.activeElement;return !!document.querySelector('.modal-fundo')||!!(a&&a.closest&&a.closest('#view')&&/INPUT|SELECT|TEXTAREA/.test(a.tagName)&&a.type!=='file');};
const online=()=>navigator.onLine!==false;
function syncOn(){return !PREVIEW&&!!(AUTH&&AUTH.refresh_token);}
function scheduleSync(){ if(!syncOn()){setStatus('','Neste aparelho');return;} setStatus('busy','Alterações a enviar'); clearTimeout(syncT); syncT=setTimeout(sync,300); }
/* endereço para onde os links dos e-mails (confirmar cadastro, nova senha) devem voltar: a própria página do app */
function VOLTA_URL(){return location.origin+location.pathname.replace(/[^/]*$/,'');}
async function api(path,opt={}){
  const r=await fetch(SB_URL+path,{...(document.visibilityState==='hidden'&&opt.body&&opt.body.length<40000?{keepalive:true}:{}),...opt,headers:{apikey:SB_KEY,'Content-Type':'application/json',...(opt.headers||{})}});
  const txt=await r.text(); let j=null; try{j=txt?JSON.parse(txt):null;}catch(e){}
  if(!r.ok){const msg=(j&&(j.msg||j.message||j.error_description||j.error))||('Erro '+r.status);const e=new Error(msg);e.status=r.status;throw e;}
  return j;
}
async function token(){
  if(AUTH.access_token&&AUTH.expires_at&&Date.now()<AUTH.expires_at-60000) return AUTH.access_token;
  /* pessoais e conjuntas sincronizam juntas: a renovação do acesso é uma só para as duas */
  if(!tkIndo) tkIndo=api('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:JSON.stringify({refresh_token:AUTH.refresh_token})}).then(setSession).finally(()=>{tkIndo=null;});
  await tkIndo; return AUTH.access_token;
}
function setSession(j){AUTH=Object.assign({},AUTH,{access_token:j.access_token,refresh_token:j.refresh_token,expires_at:Date.now()+(j.expires_in||3600)*1000,user_id:(j.user&&j.user.id)||AUTH.user_id,email:(j.user&&j.user.email)||AUTH.email});lsSet('auth',AUTH);}
async function sync(){
  if(!syncOn()) return;
  if(syncing){syncAgain=true;return;}
  if(!online()){setStatus('err','Sem internet — salvo no aparelho');return;}
  syncing=true; setStatus('busy','Sincronizando…');
  try{
    let tk;
    try{ tk=await token(); }
    catch(e){ if(e.status===400||e.status===401){ AUTH=Object.assign({},AUTH,{access_token:null,refresh_token:null}); lsSet('auth',AUTH); LOGIN_MODE='entrar'; showLogin('Sua sessão expirou. Entre de novo com seu e-mail e senha.','err'); } throw e; }
    const H={Authorization:'Bearer '+tk};
    // 1) a nuvem manda só a lista com a hora de cada documento
    const lista=await api('/rest/v1/fin_docs?select=key,updated_at',{headers:H})||[], novos=[];
    let gravar=false, adiar=false;
    for(const r of lista){
      const rt=Date.parse(r.updated_at)||0, loc=DOCS[r.key];
      if(!loc||rt>loc.t) novos.push(r.key);
      else if(loc.dirty&&rt===loc.t){ loc.dirty=false; gravar=true; }
    }
    // 2) ao mesmo tempo: envia o que mudou aqui e baixa só o que mudou lá
    const sobe=TESTE?[]:Object.keys(DOCS).filter(k=>DOCS[k].dirty&&!novos.includes(k)), quando=Object.fromEntries(sobe.map(k=>[k,DOCS[k].t]));
    const envia=async()=>{ if(!sobe.length) return;
      const body=sobe.map(k=>({user_id:AUTH.user_id,key:k,data:DOCS[k].data,updated_at:new Date(DOCS[k].t).toISOString()}));
      await api('/rest/v1/fin_docs?on_conflict=user_id,key',{method:'POST',headers:{...H,Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(body)});
      sobe.forEach(k=>{if(DOCS[k]&&DOCS[k].t===quando[k])DOCS[k].dirty=false;}); gravar=true; };   // se mudou durante o envio, vai na próxima
    const baixa=async()=>{ if(!novos.length) return; if(ocupado()){adiar=true;return;}
      const rows=await api('/rest/v1/fin_docs?select=key,data,updated_at'+(novos.length>40?'':`&key=in.(${novos.join()})`),{headers:H})||[];
      if(ocupado()){adiar=true;return;}
      let mudou=false;
      for(const r of rows){ const rt=Date.parse(r.updated_at)||0, loc=DOCS[r.key]; if(!loc||rt>loc.t){ DOCS[r.key]={data:r.data,t:rt,dirty:false}; mudou=true; } }
      if(mudou){ gravar=true; if(novos.includes('settings'))applyLook(); hydrate(); S=yr(ano); render(); } };
    const fim=await Promise.allSettled([envia(),baixa()]);
    if(gravar) saveDocs();
    const ruim=fim.find(x=>x.status==='rejected'); if(ruim) throw ruim.reason;
    LAST_SYNC=Date.now(); lsSet('lastSync',LAST_SYNC);
    if(adiar) setTimeout(sync,3000);
    if(pendeFora()) setStatus('busy','Enviando…'); else setStatus('ok','Sincronizado');
    if(document.querySelector('#banner.err')) hideBanner();
  }catch(e){
    if(e.status===401&&AUTH){ AUTH.access_token=null; lsSet('auth',AUTH); }
    else if(e.status===404){ showBanner('A tabela fin_docs não foi encontrada no Supabase. Rode o script SQL do guia e tente de novo.',true); }
    setStatus('err','Não sincronizou — salvo no aparelho');
  }finally{
    syncing=false; if(syncAgain){syncAgain=false;setTimeout(sync,300);}
  }
}
/* ao voltar, atualiza; ao sair com algo por enviar, manda na hora em vez de esperar a próxima abertura */
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')sync();else if(syncOn()&&(pendeFora()||Object.values(DOCS).some(d=>d.dirty))){clearTimeout(syncT);sync();}});
window.addEventListener('online',()=>sync());
setInterval(()=>{if(document.visibilityState==='visible')sync();},60000);

/* ============================================================
   Tela de acesso: entrar, cadastrar-se, esqueci minha senha, nova senha
   ============================================================ */
let LOGIN_MODE='entrar', RECOVERY=null, LOGIN_BUSY=false;
if(!document.getElementById('login')){const d=document.createElement('div');d.id='login';d.className='hidden';document.body.prepend(d);} // página antiga em cache
function logado(){return PREVIEW?!!lsGet('previewLogin',false):syncOn();}
function showApp(on){document.querySelector('.wrap').classList.toggle('hidden',!on);document.getElementById('login').classList.toggle('hidden',on);}
function showLogin(msg,kind){showApp(false);renderLogin(msg,kind);}
function renderLogin(msg,kind){
  const m=LOGIN_MODE, el=document.getElementById('login');
  const emailVal=(document.getElementById('lgEmail')||{}).value||(AUTH&&AUTH.email)||lsGet('lastEmail','')||'';
  const T={entrar:['Entrar','Entrar'],cadastro:['Criar sua conta','Cadastrar'],esqueci:['Recuperar senha','Enviar link'],nova:['Criar nova senha','Salvar nova senha']}[m];
  const email=m==='nova'?'':`<label for="lgEmail">E-mail<input class="field" id="lgEmail" type="email" inputmode="email" autocomplete="${m==='cadastro'?'email':'username'}" autocapitalize="off" spellcheck="false" value="${esc(emailVal)}" required></label>`;
  const senha=m==='esqueci'?'':`<label for="lgPass">${m==='nova'?'Nova senha':'Senha'}<div class="pw"><input class="field" id="lgPass" type="password" autocomplete="${m==='entrar'?'current-password':'new-password'}" ${m==='entrar'?'':'minlength="6"'} required><button type="button" class="pwt" data-lg="ver" aria-label="Mostrar senha">Mostrar</button></div></label>`;
  const senha2=m==='cadastro'||m==='nova'?`<label for="lgPass2">Confirme a senha<input class="field" id="lgPass2" type="password" autocomplete="new-password" required></label><div class="note" style="margin-top:-6px">Use pelo menos 6 caracteres.</div>`:'';
  const intro=m==='esqueci'?'<div class="note">Digite o e-mail da sua conta. Vamos enviar um link para você criar uma senha nova.</div>':m==='nova'?'<div class="note">Escolha uma senha nova para a sua conta.</div>':'';
  el.innerHTML=`<div class="lg-card">
    <div class="lg-brand"><img src="icons/icon-192.png" alt="" width="84" height="84"><div class="lg-name">Meu Bolso</div><div class="lg-tag">Renda, gastos, metas e patrimônio, mês a mês</div></div>
    <form class="lg-form" id="lgForm" novalidate>
      <h2>${T[0]}</h2>${intro}${email}${senha}${senha2}
      ${m==='entrar'?'<button type="button" class="lg-link lg-forgot" data-lg="esqueci">Esqueci minha senha</button>':''}
      <div class="lg-msg ${kind||''}" id="lgMsg" role="status">${esc(msg||'')}</div>
      <button class="btn lg-btn" type="submit" ${LOGIN_BUSY?'disabled':''}>${T[1]}</button>
      <div class="lg-alt">${m==='entrar'?'Ainda não tem conta? <button type="button" class="lg-link" data-lg="cadastro">Cadastrar-se</button>'
        :m==='nova'?'':'Já tem conta? <button type="button" class="lg-link" data-lg="entrar">Entrar</button>'}</div>
    </form>
  </div>`;
}
function lgMsg(t,kind){const e=document.getElementById('lgMsg');if(e){e.textContent=t;e.className='lg-msg '+(kind||'');}}
function lgBusy(on,txt){LOGIN_BUSY=on;const b=document.querySelector('#lgForm .lg-btn');if(b){b.disabled=on;if(txt)b.textContent=txt;}}
function traduzErro(e){
  const m=(e&&e.message)||'';
  if(!online()) return 'Sem internet. Conecte-se para entrar.';
  if(e instanceof TypeError||/failed to fetch|load failed|networkerror/i.test(m)) return 'Não foi possível falar com o servidor. Verifique sua internet e tente de novo.';
  if(/invalid login|invalid_credentials/i.test(m)) return 'E-mail ou senha incorretos.';
  if(/not confirmed/i.test(m)) return 'Seu e-mail ainda não foi confirmado. Abra o link que enviamos e tente de novo.';
  if(/already registered|already exists/i.test(m)) return 'Já existe uma conta com esse e-mail. Toque em "Entrar".';
  if(/not authorized/i.test(m)) return 'O servidor do app ainda não está liberado para enviar e-mails para esse endereço.';
  if(/rate limit|too many|security purposes/i.test(m)||e.status===429) return 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.';
  if(/different from the old|same password/i.test(m)) return 'A senha nova precisa ser diferente da anterior.';
  if(/password/i.test(m)&&/(6|short|weak|characters)/i.test(m)) return 'A senha precisa ter pelo menos 6 caracteres.';
  if(/valid email|invalid.*email|email.*invalid/i.test(m)) return 'Esse e-mail não parece válido. Confira e tente de novo.';
  if(e.status===401||/expired|invalid.*token|jwt/i.test(m)) return 'O link expirou ou já foi usado. Peça um novo em "Esqueci minha senha".';
  return 'Não deu certo: '+m;
}
const emailOk=v=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
async function lgSubmit(){
  if(LOGIN_BUSY) return;
  const m=LOGIN_MODE, g=id=>(document.getElementById(id)||{}).value||'';
  const email=g('lgEmail').trim().toLowerCase(), p1=g('lgPass'), p2=g('lgPass2');
  if(m!=='nova'&&!emailOk(email)) return lgMsg('Digite um e-mail válido.','err');
  if(m==='entrar'&&!p1) return lgMsg('Digite a sua senha.','err');
  if((m==='cadastro'||m==='nova')&&p1.length<6) return lgMsg('A senha precisa ter pelo menos 6 caracteres.','err');
  if((m==='cadastro'||m==='nova')&&p1!==p2) return lgMsg('As duas senhas não são iguais.','err');
  if(email) lsSet('lastEmail',email);
  if(PREVIEW){ // prévia: nada vai para a internet
    if(m==='esqueci'){lgMsg('Prévia: no app de verdade, chega um e-mail com o link para criar a senha nova.','ok');return;}
    lsSet('previewLogin',true); lsSet('previewEmail',email||'voce@exemplo.com'); entrarNoApp(); return;
  }
  try{
    if(m==='entrar'){lgBusy(true,'Entrando…');
      const j=await api('/auth/v1/token?grant_type=password',{method:'POST',body:JSON.stringify({email,password:p1})});
      await depoisDoLogin(j);
    }else if(m==='cadastro'){lgBusy(true,'Criando a conta…');
      const j=await api('/auth/v1/signup?redirect_to='+encodeURIComponent(VOLTA_URL()),{method:'POST',body:JSON.stringify({email,password:p1})});
      if(j&&j.access_token){await depoisDoLogin(j);showBanner('Conta criada. Bem-vindo ao Meu Bolso!');}
      else{lgBusy(false);LOGIN_MODE='entrar';renderLogin(`Conta criada! Enviamos um link de confirmação para ${email}. Abra o e-mail, toque no link e depois entre aqui.`,'ok');}
    }else if(m==='esqueci'){lgBusy(true,'Enviando…');
      await api('/auth/v1/recover?redirect_to='+encodeURIComponent(VOLTA_URL()),{method:'POST',body:JSON.stringify({email})});
      lgBusy(false,'Enviar link');lgMsg(`Pronto! Se existir uma conta com ${email}, você vai receber um link para criar uma senha nova. Confira também a caixa de spam.`,'ok');
    }else if(m==='nova'){lgBusy(true,'Salvando…');
      await api('/auth/v1/user',{method:'PUT',headers:{Authorization:'Bearer '+RECOVERY.access_token},body:JSON.stringify({password:p1})});
      const j=RECOVERY; RECOVERY=null; await depoisDoLogin(j);
      showBanner('Senha nova salva. Se você usa o app instalado na tela de início, abra-o e entre com a senha nova.');
    }
  }catch(e){lgBusy(false);renderLogin(traduzErro(e),'err');}
}
/* Depois de entrar: guarda a sessão e cuida para não misturar dados de contas diferentes no mesmo aparelho */
async function depoisDoLogin(j){
  if(!j.user){ j.user=await api('/auth/v1/user',{headers:{Authorization:'Bearer '+j.access_token}}); }
  AUTH=null; setSession(j); LOGIN_BUSY=false;
  const dono=lsGet('owner',null);
  if(dono&&dono!==AUTH.user_id){ DOCS={}; saveDocs(); LAST_SYNC=0; lsSet('lastSync',0); }      // outra conta: começa limpo e baixa os dados dela
  else if(!dono&&hasData()){ Object.keys(DOCS).forEach(k=>{DOCS[k].dirty=true;}); saveDocs(); } // dados de antes do login sobem para a conta
  lsSet('owner',AUTH.user_id);
  entrarNoApp(); await sync();
}
function entrarNoApp(){
  hydrate(); ano=HOJE_ANO; S=yr(ano); cur=today.getMonth(); tab='mes';
  applyLook(); showApp(true); render(); window.scrollTo(0,0);
  if(PREVIEW){setStatus('busy','Prévia: nada vai para a nuvem');showBanner('Prévia para validação. Os dados são de exemplo e ficam só neste navegador.');}
}
async function sair(forcar){
  const txt=document.getElementById('confSairTxt');
  if(!PREVIEW&&!forcar&&Object.values(DOCS).some(d=>d.dirty)){
    if(txt) txt.textContent='Enviando suas últimas alterações…';
    try{await sync();}catch(e){}
    if(Object.values(DOCS).some(d=>d.dirty)){
      const box=document.getElementById('confSair');
      if(box) box.innerHTML='<div>Algumas alterações ainda não foram para a nuvem (sem internet?). Se sair agora, elas se perdem.</div><div class="chips" style="margin-top:8px"><button class="btn" data-act="sairSim">Tentar de novo</button><button class="btn danger" data-act="sairForce">Sair mesmo assim</button><button class="btn cancela" data-act="sairNao">Cancelar</button></div>';
      return;
    }
  }
  if(PREVIEW){lsSet('previewLogin',false);LOGIN_MODE='entrar';showLogin('Você saiu da sua conta.','ok');return;}
  const tk=AUTH&&AUTH.access_token;
  if(tk) fetch(SB_URL+'/auth/v1/logout',{method:'POST',headers:{apikey:SB_KEY,Authorization:'Bearer '+tk}}).catch(()=>{});
  DOCS={}; saveDocs(); AUTH=null; lsSet('auth',null); lsSet('owner',null); LAST_SYNC=0; lsSet('lastSync',0);
  hydrate(); S=yr(ano); setStatus('','');
  LOGIN_MODE='entrar'; showLogin('Você saiu da sua conta.','ok');
}
/* Links que chegam por e-mail (confirmação de conta e senha nova) voltam para o app com os dados depois do # */
function lerLinkDoEmail(){
  const h=location.hash.slice(1); if(!h||!/access_token=|error=/.test(h)) return null;
  const p=new URLSearchParams(h); history.replaceState(null,'',location.pathname+location.search);
  if(p.get('error')||p.get('error_description')){
    const exp=p.get('error_code')==='otp_expired'||/expired/i.test(p.get('error_description')||'');
    return {erro:exp?'Esse link expirou ou já foi usado. Peça um novo.':'Não foi possível validar o link do e-mail. Tente de novo.'};
  }
  return {tipo:p.get('type'),j:{access_token:p.get('access_token'),refresh_token:p.get('refresh_token'),expires_in:+p.get('expires_in')||3600}};
}
document.getElementById('login').addEventListener('submit',e=>{e.preventDefault();lgSubmit();});
document.getElementById('login').addEventListener('click',e=>{
  const b=e.target.closest('[data-lg]'); if(!b) return;
  const a=b.dataset.lg;
  if(a==='ver'){const i=document.getElementById('lgPass'),i2=document.getElementById('lgPass2'),ver=i.type==='password';[i,i2].forEach(x=>{if(x)x.type=ver?'text':'password';});b.textContent=ver?'Ocultar':'Mostrar';b.setAttribute('aria-label',ver?'Ocultar senha':'Mostrar senha');return;}
  LOGIN_MODE=a; renderLogin(''); const f=document.querySelector('#lgForm .field'); f&&f.focus();
});

/* ---------- backup ---------- */
function exportar(){
  const payload={app:'financas',versao:1,exportado:new Date().toISOString(),docs:Object.fromEntries(Object.entries(DOCS).map(([k,v])=>[k,v.data]))};
  const blob=new Blob([JSON.stringify(payload,null,1)],{type:'application/json'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob);
  a.download='meu-bolso-backup-'+new Date().toISOString().slice(0,10)+'.json'; document.body.appendChild(a); a.click();
  setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},1000);
}
function importar(file){
  const rd=new FileReader();
  rd.onload=()=>{
    try{
      const j=JSON.parse(rd.result); if(!j||j.app!=='financas'||!j.docs) throw new Error('formato');
      let n=0; const now=Date.now();
      for(const k in j.docs){ if(!parseKey(k)) continue; DOCS[k]={data:j.docs[k],t:now,dirty:true}; n++; }
      saveDocs(); hydrate();
      const a=anosComDados(); ano=a.includes(HOJE_ANO)?HOJE_ANO:(a[a.length-1]||HOJE_ANO); S=yr(ano); cur=ano===HOJE_ANO?today.getMonth():0;
      applyLook(); tab='mes'; render(); scheduleSync();
      showBanner(`Backup importado: ${n} documentos (${a.join(', ')}).`);
    }catch(e){ showBanner('Esse arquivo não é um backup do app Meu Bolso.',true); }
  };
  rd.readAsText(file);
}

/* ============================================================
   Telas
   ============================================================ */
let pendingRender=false;
function anos(){const ys=new Set(anosComDados());ys.add(HOJE_ANO);ys.add(ano);return [...ys].sort();}
function renderHeader(){
  const s=settings();
  document.getElementById('h1').textContent='Meu Bolso';
  document.getElementById('hello').textContent=s.nome?`Olá, ${s.nome}. Renda, gastos, metas e patrimônio, mês a mês`:'Renda, gastos, metas e patrimônio, mês a mês';
  const ys=anos(), prox=ys[ys.length-1]+1;
  document.getElementById('years').innerHTML=ys.map(y=>`<button data-y="${y}" class="${y===ano?'on':''}">${y}</button>`).join('')+`<button data-novo="${prox}" class="novo" title="Começar o ano de ${prox}">+ ${prox}</button>`;
  document.getElementById('months').innerHTML=MES.map((n,i)=>{const c=calc(i);return `<button data-m="${i}" class="${i===cur?'on':''} ${c.n&&c.sobra<0?'neg':''}" title="${MESL[i]}">${n}</button>`}).join('');
}
let ULTIMA_TELA=null;
function moverIndicador(){
  const t=document.getElementById('tabs'); if(!t) return;
  let ind=t.querySelector('.tab-ind'); if(!ind){ind=document.createElement('span');ind.className='tab-ind';ind.setAttribute('aria-hidden','true');t.prepend(ind);}
  const b=t.querySelector('button.on'); if(!b||!b.offsetWidth){ind.style.opacity='0';return;}
  ind.style.opacity='1'; ind.style.width=b.offsetWidth+'px'; ind.style.transform=`translateX(${b.offsetLeft}px)`;
  if(t.scrollWidth>t.clientWidth){const alvo=b.offsetLeft-(t.clientWidth-b.offsetWidth)/2;t.scrollTo({left:alvo,behavior:'smooth'});}
}
addEventListener('resize',()=>moverIndicador());
function render(){
  const ae=document.activeElement;
  if(ae&&ae.closest&&ae.closest('#view')&&/INPUT|SELECT/.test(ae.tagName)&&ae.type!=='file'){pendingRender=true;return;}
  pendingRender=false;
  renderHeader();
  document.querySelectorAll('#tabs button').forEach(b=>b.classList.toggle('on',b.dataset.tab===tab));
  moverIndicador();
  document.getElementById('years').classList.toggle('hidden',tab==='ajustes'||semPeriodo());
  Object.values(charts).forEach(c=>c.destroy()); charts={};
  const v=document.getElementById('view');
  v.innerHTML= tab==='mes'?viewMes(): tab==='cartoes'?viewCartoes(): tab==='ano'?viewAno(): tab==='metas'?viewMetas(): tab==='pat'?viewPat(): viewAjustes();
  if(tab==='cartoes') previewCompra();
  document.body.classList.toggle('sem-per',semPeriodo());
  const chave=tab+'|'+ano+'|'+cur+(tab==='metas'?METAV+METASEL:'');
  /* animação só ao trocar de aba ou de mês; depois a classe sai, para a tela não "pular" de novo a cada atualização */
  clearTimeout(window.__entraT);
  if(ULTIMA_TELA&&ULTIMA_TELA!==chave){v.classList.remove('entra','entra-mes');void v.offsetWidth;v.classList.add(ULTIMA_TELA.split('|')[0]!==tab?'entra':'entra-mes');window.__entraT=setTimeout(()=>v.classList.remove('entra','entra-mes'),700);}
  else v.classList.remove('entra','entra-mes');
  ULTIMA_TELA=chave;
  if(tab==='ano') chartAno(); if(tab==='pat') chartPat();
}
document.addEventListener('focusout',()=>setTimeout(()=>{if(pendingRender)render();},0));
document.addEventListener('click',e=>{if(FP&&e.target.isConnected&&!e.target.closest('.fwrap')){FP=null;FSTEP=null;render();}});   // tocar fora fecha
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&FP&&!document.querySelector('.modal')){if(FSTEP){FSTEP=null;}else{FP=null;}render();}});

function catOpts(tipo,sel){const l=cats(tipo);return l.concat(sel&&!l.includes(sel)?[sel]:[]).map(c=>`<option ${c===sel?'selected':''}>${esc(c)}</option>`).join('');}
/* ---------- seletor de categoria com o visual do app (lista própria + "Nova categoria") ---------- */
const CAT_VAZIA='Escolha a categoria';
function catPick(id,tipo,sel){
  if(sel!=='') sel=sel||cats(tipo)[0]||'Outros';
  return `<div class="catpick${sel?'':' vazia'}" data-tipo="${esc(tipo)}"><input type="hidden" id="${id}" value="${esc(sel)}">
    <button type="button" class="field cp-btn" aria-haspopup="listbox" aria-expanded="false"><span class="cp-txt">${esc(sel||CAT_VAZIA)}</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
    <div class="cp-menu" role="listbox" hidden></div></div>`;
}
function tipoPick(id,sel){
  return `<div class="catpick${sel?'':' vazia'}" data-kind="tipo"><input type="hidden" id="${id}" value="${esc(sel)}">
    <button type="button" class="field cp-btn" aria-haspopup="listbox" aria-expanded="false"><span class="cp-txt">${esc(sel||'Escolha o tipo')}</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
    <div class="cp-menu" role="listbox" hidden></div></div>`;
}
/* lista simples (parcelas, tema...): o campo continua sendo o <select>, mas quem abre é a lista do app */
function selApp(html){return `<div class="catpick cp-sel" data-kind="sel">${html.replace('<select ','<select tabindex="-1" aria-hidden="true" ')}<button type="button" class="cp-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="Escolher"></button><div class="cp-menu" role="listbox" hidden></div></div>`;}
function cpMontar(box){
  if(box.dataset.kind==='sel'){const sl=box.querySelector('select');
    box.querySelector('.cp-menu').innerHTML=`<div class="cp-lista">${[...sl.options].filter(o=>!o.disabled).map(o=>`<button type="button" class="cp-opt ${o.selected?'on':''}" role="option" aria-selected="${o.selected}" data-cp="${esc(o.value)}"><span>${esc(o.textContent)}</span><span class="cp-ck">${o.selected?ICO_OK:''}</span></button>`).join('')}</div>`;return;}
  if(box.dataset.kind==='onde'){const atual=box.querySelector('input[type=hidden]').value;
    box.querySelector('.cp-menu').innerHTML=`<div class="cp-lista">${[''].concat(CARTOES.map(k=>k.id)).map(id=>`<button type="button" class="cp-opt ${id===atual?'on':''}" role="option" aria-selected="${id===atual}" data-cp="${esc(id)}"><span>${ondeRot(id)}</span><span class="cp-ck">${id===atual?ICO_OK:''}</span></button>`).join('')}</div>`;return;}
  if(box.dataset.kind==='meta'){const atual=box.querySelector('input[type=hidden]').value;
    box.querySelector('.cp-menu').innerHTML=`<div class="cp-lista">${[''].concat(METAS.filter(z=>!z.concluida||z.id===atual).map(z=>z.id)).map(id=>`<button type="button" class="cp-opt ${id===atual?'on':''}" role="option" aria-selected="${id===atual}" data-cp="${esc(id)}"><span>${metaRot(id,true)}</span><span class="cp-ck">${id===atual?ICO_OK:''}</span></button>`).join('')}</div>`;return;}
  if(box.dataset.kind==='tipo'){const atual=box.querySelector('input[type=hidden]').value;
    box.querySelector('.cp-menu').innerHTML=`<div class="cp-lista">${TIPOS.map(c=>`<button type="button" class="cp-opt ${c===atual?'on':''}" role="option" aria-selected="${c===atual}" data-cp="${esc(c)}"><span>${esc(c)}</span><span class="cp-ck">${c===atual?ICO_OK:''}</span></button>`).join('')}</div>`;return;}
  const tipo=box.dataset.tipo, atual=box.querySelector('input[type=hidden]').value, l=cats(tipo);
  if(!tipo){box.querySelector('.cp-menu').innerHTML='<div class="cp-lista"><div class="note" style="padding:10px">Escolha o tipo primeiro: as categorias mudam conforme o tipo (despesa, renda…).</div></div>';return;}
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
function cpEscolher(box,c){if(box.dataset.kind==='sel'){const sl=box.querySelector('select');sl.value=c;cpFechar();box.querySelector('.cp-btn').focus();sl.dispatchEvent(new Event('change',{bubbles:true}));return;}
  const inp=box.querySelector('input[type=hidden]');inp.value=c;if(box.dataset.kind==='onde')box.querySelector('.cp-txt').innerHTML=ondeRot(c);else if(box.dataset.kind==='meta')box.querySelector('.cp-txt').innerHTML=metaRot(c);else box.querySelector('.cp-txt').textContent=c;box.classList.remove('vazia','erro');const em=box.querySelector('.cp-msg');if(em)em.remove();cpFechar();box.querySelector('.cp-btn').focus();inp.dispatchEvent(new Event('change',{bubbles:true}));}
function setCatPick(id,tipo,sel,vazia){const inp=document.getElementById(id);if(!inp)return;const box=inp.closest('.catpick');box.dataset.tipo=tipo;const l=cats(tipo);const v=sel&&l.includes(sel)?sel:(l.length===1?l[0]:vazia?'':(l[0]||'Outros')); /* tipo com uma categoria só (ex.: Reembolso) já vem preenchido */inp.value=v;box.querySelector('.cp-txt').textContent=v||CAT_VAZIA;box.classList.toggle('vazia',!v);}
/* categoria obrigatória: avisa no próprio seletor */
function faltaCat(id,msg){const inp=document.getElementById(id);if(!inp||inp.value)return false;const box=inp.closest('.catpick');box.classList.add('erro');
  if(!box.querySelector('.cp-msg'))box.insertAdjacentHTML('beforeend',`<div class="cp-msg" role="alert">${msg||'Escolha uma categoria.'}</div>`);box.querySelector('.cp-btn').focus();return true;}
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
function tipoOpts(sel){return TIPOS.map(t=>`<option ${t===sel?'selected':''}>${t}</option>`).join('');}
/* ---------- filtros e datas dos lançamentos ---------- */
const CORES_CARTAO=[['roxo','Roxo','#7c3aed','#4c1d95'],['grafite','Grafite','#4b5563','#111827'],['azul','Azul','#2563eb','#1e3a8a'],['verde','Verde','#059669','#064e3b'],['petroleo','Azul-petróleo','#0e7490','#083344'],['laranja','Laranja','#f97316','#9a3412'],['vermelho','Vermelho','#dc2626','#7f1d1d'],['rosa','Rosa','#db2777','#831843'],['dourado','Dourado','#c99a2e','#6b4f12'],['prata','Prata','#a1a8b3','#4b5563'],['vinho','Vinho','#9f1239','#4c0519'],['oliva','Oliva','#65a30d','#365314'],
  ['preto','Preto','#2e2e33','#050506'],['marinho','Azul-marinho','#1e3a5f','#0b1526'],['indigo','Índigo','#4f46e5','#1e1b4b'],['ceu','Azul-céu','#0284c7','#0c4a6e'],['turquesa','Turquesa','#0d9488','#134e4a'],['musgo','Verde-musgo','#4d5d3a','#232b1a'],['magenta','Magenta','#c026d3','#701a75'],['coral','Coral','#f43f5e','#9f1239'],['terracota','Terracota','#c2633f','#6b2c17'],['cobre','Cobre','#b06c2c','#5c3413'],['marrom','Marrom','#7c4a2d','#2f1a0f'],['cinza','Cinza','#6b7280','#374151'],
  ['branco','Branco','#ffffff','#d3dae1'],['champanhe','Champanhe','#f3e3c3','#cfae74'],['amarelo','Amarelo','#fde047','#eab308'],['pessego','Pêssego','#fdc896','#f98f3c'],['rosaclaro','Rosa-claro','#fbcfe8','#f07ab8'],['lilas','Lilás','#ddd0fe','#a184f5'],['azulclaro','Azul-claro','#bfe3fd','#5fb2ee'],['menta','Verde-menta','#a7f3d0','#34c991'],['limao','Verde-limão','#d9f99d','#93cf2c'],
  ['pordosol','Pôr do sol','#ea580c','#be185d'],['aurora','Aurora','#059669','#1d4ed8'],['galaxia','Galáxia','#7c3aed','#0e7490'],['oceano','Oceano','#0891b2','#4338ca'],['neon','Neon','#db2777','#4f46e5'],['floresta','Floresta','#4d7c0f','#115e59']];
const PALETAS=[['Fortes',0,24],['Claras',24,33],['Duas cores',33,39]];
/* cor escolhida pela pessoa ('#rrggbb'): a segunda cor do degradê é a mesma, mais escura */
const corPropria=h=>['#','Sua cor',h,'#'+[1,3,5].map(i=>Math.round(parseInt(h.slice(i,i+2),16)*.55).toString(16).padStart(2,'0')).join('')];
/* cartão claro pede letra escura */
function corClara([,,a,b]){const L=h=>[1,3,5].map(i=>{const v=parseInt(h.slice(i,i+2),16)/255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4;}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);return L(a)*.6+L(b)*.4>.42;}
function corCartao(k){if(/^#[0-9a-f]{6}$/i.test(k.cor||''))return corPropria(k.cor);const i=CARTOES.indexOf(k);return CORES_CARTAO.find(c=>c[0]===k.cor)||CORES_CARTAO[(i<0?0:i)%12];}
function corPick(nome,sel,propria){
  const um=([id,nm,c1,c2])=>`<label class="corsw" title="${nm}" style="--c1:${c1};--c2:${c2}"><input type="radio" name="${nome}" value="${id}" ${id===sel?'checked':''} aria-label="${nm}"><span></span></label>`;
  const p=propria||'#1f5c46';
  return `<div role="radiogroup" aria-label="Cor do cartão">${PALETAS.map(([t,a,b])=>`<div class="corgrupo">${t}</div><div class="corpick">${CORES_CARTAO.slice(a,b).map(um).join('')}</div>`).join('')}
    <div class="corgrupo">Outra cor</div><div class="corpick"><label class="corsua" style="--c1:${p};--c2:${corPropria(p)[3]}"><input type="radio" name="${nome}" value="${p}" ${propria?'checked':''} aria-label="Sua cor"><span></span>Escolher a minha cor<input type="color" value="${p}" aria-label="Escolher a minha cor"></label></div></div>`;
}
function corEscolhida(raiz,nome){const r=raiz.querySelector(`input[name="${nome}"]:checked`);return r?r.value:null;}
let CCSEL='';            // cartão aberto na aba Cartões ('' = tela com os desenhos)
let CARDFORM=false;   // formulário de novo cartão aberto?
let F={tipo:'',cat:'',valor:'',sit:''};            // aba Mês
document.addEventListener('change',e=>{const sl=e.target.closest&&e.target.closest('[data-ordsel]'); if(!sl) return; const [c,d]=sl.value.split(':'); ORDM={c,d:+d}; lsSet('ordMes2',ORDM); render();});
let ORDM=(()=>{const o=lsGet('ordMes2',null);return o&&o.c?o:{c:'',d:-1};})();   /* c vazio = ordem normal (mais recentes primeiro), nenhuma coluna destacada */   // ordem da lista do mês (d: 1 crescente, -1 decrescente)
const ORD_PADRAO={data:-1,desc:1,tipo:1,valor:-1,sit:1};
const ORD_OPCOES=[['data:-1','Mais recentes'],['data:1','Mais antigos'],['valor:-1','Maior valor'],['valor:1','Menor valor'],['sit:1','Pagos primeiro'],['sit:-1','A pagar primeiro'],['desc:1','Descrição (A–Z)'],['tipo:1','Tipo (A–Z)']];
function ordMes(a,b){
  const d=ORDM.d, cmp=(x,y)=>String(x||'').localeCompare(String(y||''),'pt-BR',{sensitivity:'base'});
  const porData=(diaDe(b)-diaDe(a))||(b._i-a._i);
  let r=0;
  if(!ORDM.c) return porData;
  if(ORDM.c==='data') return ((diaDe(a)-diaDe(b))||(a._i-b._i))*d;
  if(ORDM.c==='desc') r=cmp(a.desc,b.desc);
  else if(ORDM.c==='tipo') r=cmp(a.tipo,b.tipo)||cmp(a.cat,b.cat);
  else if(ORDM.c==='valor') r=(Number(a.valor)||0)-(Number(b.valor)||0);
  else if(ORDM.c==='sit') r=(a.pago?0:1)-(b.pago?0:1);
  return r*d||porData;
}
function thOrd(c,rot,cls){const on=ORDM.c===c, seta=on?(ORDM.d>0?'▲':'▼'):'↕';
  return `<th class="${cls||''}" aria-sort="${on?(ORDM.d>0?'ascending':'descending'):'none'}"><button type="button" class="th-ord ${on?'on':''}" data-ord="${c}" title="Ordenar por ${rot.toLowerCase()}">${rot}<span class="th-seta" aria-hidden="true">${seta}</span></button></th>`;}
let FC={cartao:'',cat:'',valor:'',sit:''};         // compras no cartão
const FAIXAS=[['','Valor'],['0-100','Até R$ 100'],['100-500','R$ 100 a R$ 500'],['500-1000','R$ 500 a R$ 1.000'],['1000-','Acima de R$ 1.000']];
function naFaixa(v,f){if(!f)return true;const [a,b]=f.split('-');v=Math.abs(Number(v)||0);return v>=(+a||0)&&(b===''||v<=+b);}
const fv=f=>f?String(f).split('|'):[];   /* filtro com vários valores: 'Renda|Reembolso' */
function tipoOk1(f,tipo){return f==='entradas'?(ENTRADA.has(tipo)||tipo==='Vale (benefício)'):f==='rendas'?(tipo==='Renda'||tipo==='Vale (benefício)'):tipo===f;}
function tipoOk(f,tipo){return !f||fv(f).some(x=>tipoOk1(x,tipo));}
function catOk(f,cat){return !f||fv(f).includes(cat);}
function sitOk(f,pago){return !f||(f==='pago'?pago:!pago);}
function compraSitOk(f,x){return !f||(f==='separada'?!!x.sep:f==='avista'?x.total<=1:f==='parcelada'?x.total>1:f==='terceiro'?!!x.terceiro:true);}
function filtrosAtivos(o){return Object.values(o).some(Boolean);}
function diasNoMes(y,m){return new Date(y,m+1,0).getDate();}
function isoDe(y,m,d){return `${y}-${pad(m)}-${String(d).padStart(2,'0')}`;}
function diaDe(x){return x&&typeof x.data==='string'&&/^\d{4}-\d\d-\d\d$/.test(x.data)?+x.data.slice(8,10):0;}
function diaPadrao(){const h=new Date();return (ano===h.getFullYear()&&cur===h.getMonth())?h.getDate():1;}
const ICO_REEMB='<svg class="ico-cofre" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v4h4"/><path d="M12 7.5v9M14.5 9.5c-.4-.9-1.4-1.4-2.5-1.4-1.4 0-2.5.8-2.5 1.9s1 1.5 2.5 1.9 2.5.9 2.5 2-1.1 1.9-2.5 1.9c-1.2 0-2.2-.6-2.6-1.5"/></svg>';
const ICO_LAPIS='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>';
const ICO_COFRE='<svg class="ico-cofre" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 8.5c-.6-1-1.5-1.8-2.6-2.3L17 3.5l-3 1.3A9 9 0 0 0 12 4.6c-4.4 0-8 2.9-8 6.6 0 2 1 3.8 2.6 5L7 20h3l.6-1.6c.5.1 1 .1 1.4.1s1 0 1.4-.1L14 20h3l.5-3.6c.9-.7 1.6-1.5 2-2.4H21v-4h-1.5c-.1-.5-.3-1-.5-1.5z"/><circle cx="15.5" cy="10" r=".6" fill="currentColor"/></svg>';
const ICO_LIXO='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/></svg>';
/* janela de confirmação do próprio app (o confirm() do navegador é feio e não funciona em todo lugar) */
/* janela com as compras da fatura que já tiveram o dinheiro separado */
function janelaSeparadas(cardId,fy,fm,doMes){
  if(fy==null){fy=ano;fm=cur;}
  const base=doMes?separadasNoMes(ano,cur).filter(x=>x.cartao===cardId&&x._fy===fy&&x._fm===fm):yr(fy).cc[fm].compras.filter(x=>x.cartao===cardId&&naCaixinha(x)>0);
  const lista=base.slice().sort((a,b)=>(a.data||'').localeCompare(b.data||''));
  const vC=x=>doMes?Number(x.valor)||0:naCaixinha(x), tot=lista.reduce((a,x)=>a+vC(x),0);
  const ant=document.activeElement, w=document.createElement('div'); w.className='modal-fundo';
  w.innerHTML=`<div class="modal modal-lista" role="dialog" aria-modal="true" aria-labelledby="sjT">
    <div class="sj-top"><div><h2 id="sjT">Dinheiro separado</h2><div class="note">${doMes?`Feitas em ${MESL[cur].toLowerCase()} · `:''}Fatura ${esc(nomeCartao(cardId))} – ${MESL[fm]}${fy!==ano?'/'+fy:''}</div></div><button class="sj-x" data-r="0" aria-label="Fechar">×</button></div>
    <ul class="sj-lista">${lista.map(x=>{const d=x.data?{m:+x.data.slice(5,7)-1}:null;return `<li><div><b>${esc(x.desc)}</b><div class="note">${x.data?fmtData(x.data):'sem data'} · ${esc(x.cat)}${!doMes&&guardado(x)?` · ${esc(x.quem||'outra pessoa')} devolveu ${brl(guardado(x))}, guardado aqui`:''}${d&&!doMes&&x.sep&&cents(x.valor-guardado(x))>0?` · separado em ${MESL[d.m].toLowerCase()}`:''}</div></div><span class="sj-v">${brl(vC(x))}</span></li>`;}).join('')}</ul>
    <div class="sj-tot"><span>Total separado (${lista.length} ${lista.length===1?'compra':'compras'})</span><b>${brl(tot)}</b></div>
    <div class="modal-bt"><button class="btn ghost" data-r="0">Fechar</button><button class="btn" data-r="1">Ver na aba Cartões</button></div></div>`;
  const fim=v=>{document.removeEventListener('keydown',tecla,true);w.remove();if(v){if(fy!==ano){ano=fy;S=yr(fy);}cur=fm;tab='cartoes';render();}else ant&&ant.focus&&ant.focus();};
  const tecla=e=>{if(e.key==='Escape'){e.preventDefault();fim(false);}};
  w.addEventListener('click',e=>{const b=e.target.closest('[data-r]');if(b)fim(b.dataset.r==='1');else if(e.target===w)fim(false);});
  document.addEventListener('keydown',tecla,true);
  document.body.appendChild(w); w.querySelector('.sj-x').focus();
}
/* janela para editar um lançamento do mês (data, descrição, tipo, categoria, valor e situação) */
function janelaEditar(i){
  const y=ano, m=cur, it=yr(y).months[m][i]; if(!it) return;
  const l=limMes(), dd=diaDe(it)?it.data:'';
  const vin=it.reemb?yr(y).months[m].find(z=>z.id===it.reemb):null; /* reembolso ligado a esta despesa */
  const ant=document.activeElement, w=document.createElement('div'); w.className='modal-fundo';
  w.innerHTML=`<form class="modal modal-lista modal-edit" role="dialog" aria-modal="true" aria-labelledby="edT" novalidate>
    <div class="sj-top"><div><h2 id="edT">Editar lançamento</h2><div class="note">${MESL[m]} de ${y}</div></div><button type="button" class="sj-x" data-r="0" aria-label="Fechar">×</button></div>
    <div class="ed-grid">
      <label class="ed-full">Descrição<input class="field" id="eDesc" value="${esc(it.desc)}" required></label>
      <label>Data<input class="field" type="date" id="eData" value="${dd}"></label>
      <label>Valor (R$)<input class="field" id="eVal" inputmode="decimal" autocomplete="off" value="${hide()?'':fmtMoeda(it.valor)}" placeholder="0,00" required></label>
      <div class="ed-lab">Tipo${tipoPick('eTipo',it.tipo)}</div>
      <div class="ed-lab">Categoria${catPick('eCat',it.tipo,it.cat||'')}</div>
      ${campoMeta('e',it.tipo,it.meta||'')}
      <label class="ed-full" id="eQuemBox" ${it.tipo==='Reembolso'?'':'hidden'}><span>De quem? <span class="note">(quem vai te pagar · aparece no PDF de reembolsos)</span></span><input class="field" id="eQuem" maxlength="40" value="${esc(it.tipo==='Reembolso'?pessoaReemb(it):'')}" placeholder="Ex.: Vitória"></label>
      <label class="ed-full" id="eDeBox" ${it.tipo==='Reembolso'?'':'hidden'}><span>Reembolso de qual despesa? <span class="note">(para o Gasto real mostrar a sua parte)</span></span>${selApp(`<select class="field" id="eDe"><option value="" ${!it.de?'selected':''}>Automático (pelo nome)</option>${yr(y).months[m].filter(z=>z.tipo==='Despesa').map(z=>`<option value="${esc(z.id)}" ${it.de===z.id?'selected':''}>${esc(z.desc)} · ${brl(z.valor)}</option>`).join('')}<option value="-" ${it.de==='-'?'selected':''}>Nenhuma</option></select>`)}</label>
      <div class="ed-full note sepnote" id="eMove" hidden></div>
      <label class="ed-full ed-chk"><input type="checkbox" id="ePago" ${it.pago?'checked':''}> <span id="ePagoT">${recebe(it.tipo)?'Já recebido':'Já pago'}</span></label>
      <label class="ed-full ed-chk"><input type="checkbox" id="eFixo" ${ehFixo(it)?'checked':''}> <span>Fixo (repete todo mês) <span class="note">· entra no "Copiar fixos"</span></span></label>
      <label class="ed-full ed-chk" id="eReqBox" ${it.tipo==='Despesa'?'':'hidden'}><input type="checkbox" id="eReq" ${vin?'checked':''}> <span>Este lançamento requer reembolso?</span></label>
      <div class="ed-full ed-grid nreq" id="eReqCampos" ${vin&&it.tipo==='Despesa'?'':'hidden'}>
        <label>Quem vai te pagar?<input class="field" id="eRQuem" maxlength="40" value="${esc(vin?pessoaReemb(vin):'')}" placeholder="Ex.: Vitória"></label>
        <label>Valor do reembolso (R$)<input class="field" id="eRVal" inputmode="decimal" autocomplete="off" value="${vin&&!hide()?fmtMoeda(vin.valor):''}" placeholder="o valor todo"></label>
        <div class="ed-full note">${vin?`Ligado ao reembolso "${esc(vin.desc)}". Desmarcar a caixinha apaga esse reembolso.`:'O app cria o reembolso a receber junto, com o nome da pessoa na frente.'}</div>
      </div>
    </div>
    <div class="modal-bt"><button type="button" class="btn cancela" data-r="0">Cancelar</button><button type="submit" class="btn">Salvar</button></div></form>`;
  const fim=()=>{document.removeEventListener('keydown',tecla,true);w.remove();ant&&ant.focus&&ant.isConnected&&ant.focus();};
  const tecla=e=>{if(e.key==='Escape'){e.preventDefault();fim();}};
  const q=id=>w.querySelector('#'+id);
  const avisoMove=()=>{const dt=q('eData').value,el=q('eMove');if(/^\d{4}-\d\d-\d\d$/.test(dt)&&dt.slice(0,7)!==`${y}-${pad(m)}`){const ny=+dt.slice(0,4),nm=+dt.slice(5,7)-1;el.textContent=`Ao salvar, este lançamento passa para ${MESL[nm]} de ${ny}.`;el.hidden=false;}else el.hidden=true;};
  q('eData').addEventListener('input',avisoMove); q('eData').addEventListener('change',avisoMove);
  q('eTipo').addEventListener('change',()=>{const t=q('eTipo').value,c=q('eCat').value;setCatPick('eCat',t,c,true);q('eMetaBox').hidden=t!=='Investimento'||!METAS.length;q('eQuemBox').hidden=t!=='Reembolso';q('eDeBox').hidden=t!=='Reembolso';q('eReqBox').hidden=t!=='Despesa';q('eReqCampos').hidden=t!=='Despesa'||!q('eReq').checked;q('ePagoT').textContent=recebe(t)?'Já recebido':'Já pago';});
  q('eReq').addEventListener('change',()=>{q('eReqCampos').hidden=!q('eReq').checked;if(q('eReq').checked&&!q('eRQuem').value)q('eRQuem').focus();});
  q('eRVal').addEventListener('input',e=>{const el=e.target;el.value=el.value.replace(/[^\d.,]/g,'');});
  w.addEventListener('click',e=>{if(e.target.closest('[data-r]')||e.target===w)fim();});
  w.querySelector('form').addEventListener('submit',e=>{e.preventDefault();
    const d=q('eDesc').value.trim(), v=hide()&&!q('eVal').value?it.valor:parseBR(q('eVal').value), dt=q('eData').value;
    if(!d){avisoCampo(q('eDesc'),'Escreva uma descrição (ex.: Mercado).');return;}
    if(!(v>0)){avisoCampo(q('eVal'),'Digite um valor maior que zero, só com números (ex.: 18,50).');return;}
    if(faltaCat('eCat')) return;
    if(dt&&!/^\d{4}-\d\d-\d\d$/.test(dt)){avisoCampo(q('eData'),'Escolha uma data válida no calendário.');return;}
    const req=q('eTipo').value==='Despesa'&&q('eReq').checked, rq=q('eRQuem').value.trim(), rv=q('eRVal').value.trim()?parseBR(q('eRVal').value):(vin&&hide()?vin.valor:v);
    if(req&&!rq){avisoCampo(q('eRQuem'),'Escreva o nome de quem vai te pagar.');return;}
    if(req&&!(rv>0)){avisoCampo(q('eRVal'),'Digite um valor maior que zero (ex.: 456,52).');return;}
    if(req&&rv>v+0.004){avisoCampo(q('eRVal'),'O reembolso não pode ser maior que o valor do lançamento.');return;}
    it.desc=d; it.valor=v; it.tipo=q('eTipo').value; it.cat=q('eCat').value; it.pago=q('ePago').checked; it.fixo=q('eFixo').checked; if(it.tipo==='Investimento'&&q('eMeta').value) it.meta=q('eMeta').value; else delete it.meta; {const qm=q('eQuem').value.trim(); if(it.tipo==='Reembolso'&&qm) it.quem=qm; else delete it.quem; const de=q('eDe').value; if(it.tipo==='Reembolso'&&de) it.de=de; else delete it.de;} if(dt) it.data=dt; else delete it.data;
    /* reembolso ligado: cria, atualiza ou apaga */
    let rb=vin;
    if(req){ if(!rb){rb={id:uid(),tipo:'Reembolso',cat:cats('Reembolso')[0]||'Reembolso',pago:false,vinc:it.id};yr(y).months[m].push(rb);}
      rb.desc=`${rq} – ${d}`; rb.valor=Math.round(rv*100)/100; rb.quem=rq; rb.fixo=it.fixo; if(it.data) rb.data=it.data; else delete rb.data; it.reemb=rb.id; }
    else { if(rb&&it.tipo==='Despesa'){const arr=yr(y).months[m],j=arr.indexOf(rb);if(j>=0)arr.splice(j,1);} if(rb&&it.tipo!=='Despesa') delete rb.vinc; delete it.reemb; rb=null; }
    if(dt&&dt.slice(0,7)!==`${y}-${pad(m)}`){   // mudou de mês: o lançamento (e o reembolso ligado) vão para a lista do outro mês
      const ny=+dt.slice(0,4), nm=+dt.slice(5,7)-1, arr=yr(y).months[m], idx=arr.indexOf(it);
      if(idx>=0) arr.splice(idx,1);
      yr(ny).months[nm].push(it); yr(ny).keep=true;
      if(rb){const j=arr.indexOf(rb); if(j>=0){arr.splice(j,1); yr(ny).months[nm].push(rb);}}
      touch(monthKey(y,m)); touch(monthKey(ny,nm)); fim(); render();
      showBanner(`"${d}" foi para ${MESL[nm]} de ${ny}. Para ver, escolha ${MES[nm]}${ny!==ano?' de '+ny:''} na barra de meses.`);
      return;}
    touch(monthKey(y,m)); fim(); render();});
  document.addEventListener('keydown',tecla,true);
  document.body.appendChild(w); q('eDesc').focus();
}
/* janela para editar uma compra do cartão (descrição, categoria, valor e dinheiro separado) */
function janelaEditarCompra(id){
  const y=ano, m=cur, x=yr(y).cc[m].compras.find(z=>z.id===id); if(!x) return;
  const k=CARTOES.find(z=>z.id===x.cartao)||{}, parc=x.total>1, podeSep=k.separa&&!parc&&!(guardado(x)&&cents(x.valor-guardado(x))<=0);
  const grp=[];cadaCompra(z=>{if(z.grupo===x.grupo)grp.push(z);}); const totG=grp.reduce((a,z)=>a+(Number(z.valor)||0),0), rvG=grp.reduce((a,z)=>a+vReemb(z),0), parcial=x.terceiro&&rvG<totG-0.004;
  const ant=document.activeElement, w=document.createElement('div'); w.className='modal-fundo';
  w.innerHTML=`<form class="modal modal-lista modal-edit" role="dialog" aria-modal="true" aria-labelledby="ecT" novalidate>
    <div class="sj-top"><div><h2 id="ecT">Editar compra</h2><div class="note">${esc(k.nome||'Cartão')} · ${x.data?fmtData(x.data):'sem data'}${parc?` · parcela ${x.parcela} de ${x.total}`:''}</div></div><button type="button" class="sj-x" data-r="0" aria-label="Fechar">×</button></div>
    <div class="ed-grid">
      <label class="ed-full">Descrição<input class="field" id="ecDesc" value="${esc(x.desc)}" required></label>
      <div class="ed-lab">Categoria${catPick('ecCat','Despesa',x.cat||'')}</div>
      <label>Valor${parc?' da parcela':''} (R$)<input class="field" id="ecVal" inputmode="decimal" autocomplete="off" value="${hide()?'':fmtMoeda(x.valor)}" placeholder="0,00" required></label>
      <label class="ed-full ed-chk"><input type="checkbox" id="ecReq" ${x.terceiro?'checked':''}> <span>Esta compra requer reembolso?</span></label>
      <div class="ed-full ed-grid nreq" id="ecReqCampos" ${x.terceiro?'':'hidden'}>
        <label>Quem vai te pagar?<input class="field" id="ecQuem" maxlength="40" value="${esc(x.terceiro?(x.quem||''):'')}" placeholder="Ex.: Vitória"></label>
        <label>Valor do reembolso parcial<input class="field" id="ecRVal" inputmode="decimal" autocomplete="off" value="${parcial&&!hide()?fmtMoeda(rvG):''}" placeholder="vazio = compra toda"></label>
        <div class="ed-full dica-reemb" role="note"><span aria-hidden="true">ⓘ</span><span>Só preencha o valor se o reembolso for <b>parcial</b>, ou seja, se a pessoa vai pagar só uma parte da compra (ex.: metade). Se ela vai pagar a compra toda, deixe em branco.</span></div>
        <div class="ed-full note" id="ecRInfo"></div>
      </div>
      ${parc?'':`<label class="ed-full ed-chk"><input type="checkbox" id="ecAssin" ${x.assin?'checked':''}> <span>Assinatura (repete todo mês) <span class="note">· entra no "Copiar fixos"</span></span></label>`}
      ${podeSep?`<label class="ed-full ed-chk"><input type="checkbox" id="ecSep" ${x.sep?'checked':''}> Já separei o dinheiro desta compra</label>`:''}
    </div>
    <div class="note">${parc?'A descrição, a categoria e a pessoa mudam em todas as parcelas; o valor muda só nesta parcela. ':''}Com "requer reembolso" marcado, a parte da pessoa vira reembolso a receber; desmarque para a compra voltar a ser só sua. Para mudar a data ou o cartão, exclua a compra e lance de novo.</div>
    <div class="modal-bt"><button type="button" class="btn cancela" data-r="0">Cancelar</button><button type="submit" class="btn">Salvar</button></div></form>`;
  const fim=()=>{document.removeEventListener('keydown',tecla,true);w.remove();ant&&ant.focus&&ant.isConnected&&ant.focus();};
  const tecla=e=>{if(e.key==='Escape'){e.preventDefault();fim();}};
  const q=i=>w.querySelector('#'+i);
  w.addEventListener('click',e=>{if(e.target.closest('[data-r]')||e.target===w)fim();});
  q('ecReq').addEventListener('change',()=>{q('ecReqCampos').hidden=!q('ecReq').checked;if(q('ecReq').checked&&!q('ecQuem').value)q('ecQuem').focus();});
  q('ecRVal').addEventListener('input',e=>{e.target.value=e.target.value.replace(/[^\d.,]/g,'');});
  const infoE=()=>{const quem=q('ecQuem').value.trim()||'A pessoa', rv=q('ecRVal').value.trim()?parseBR(q('ecRVal').value):0, tt=totG-(Number(x.valor)||0)+(q('ecVal').value.trim()?parseBR(q('ecVal').value):(Number(x.valor)||0));
    q('ecRInfo').innerHTML=infoReemb(quem,rv,tt,parc?x.total:1);};
  ['ecRVal','ecQuem','ecVal'].forEach(i=>q(i).addEventListener('input',infoE)); infoE();
  w.querySelector('form').addEventListener('submit',e=>{e.preventDefault();
    const d=q('ecDesc').value.trim(), v=hide()&&!q('ecVal').value?x.valor:parseBR(q('ecVal').value), c=q('ecCat').value;
    if(!d){avisoCampo(q('ecDesc'),'Escreva uma descrição (ex.: Mercado).');return;}
    if(!(v>0)){avisoCampo(q('ecVal'),'Digite um valor maior que zero, só com números (ex.: 18,50).');return;}
    if(faltaCat('ecCat')) return;
    const keys=new Set([ccKey(y,m)]);
    const req=q('ecReq').checked, quem=req?q('ecQuem').value.trim():'', terc=!!quem;
    if(req&&!quem){avisoCampo(q('ecQuem'),'Escreva o nome de quem vai te pagar.');return;}
    const rvT=req&&q('ecRVal').value.trim()?parseBR(q('ecRVal').value):(req&&hide()&&parcial?rvG:0), totNovo=totG-(Number(x.valor)||0)+v;
    if(req&&q('ecRVal').value.trim()&&!(rvT>0)){avisoCampo(q('ecRVal'),'Digite um valor maior que zero (ex.: 150,00).');return;}
    if(rvT>totNovo+0.004){avisoCampo(q('ecRVal'),'O reembolso não pode ser maior que o valor da compra.');return;}
    cadaCompra((z,yy,mm)=>{if(z.grupo!==x.grupo)return; let mudou=false;
      if(z.desc!==d||z.cat!==c){z.desc=d;z.cat=c;mudou=true;}
      if(!!z.terceiro!==terc||(terc&&z.quem!==quem)){ if(!terc||!z.terceiro) z.recebido=false; z.terceiro=terc; z.quem=terc?quem:''; mudou=true;}
      if(mudou) keys.add(ccKey(yy,mm));});
    x.valor=v;
    if(terc) repartirReemb(grp,rvT); else grp.forEach(z=>delete z.rv);
    cadaCompra((z,yy,mm)=>{if(z.grupo===x.grupo)keys.add(ccKey(yy,mm));});
    if(!parc){if(q('ecAssin').checked)x.assin=true;else delete x.assin;} if(podeSep){if(q('ecSep').checked)x.sep=true;else delete x.sep;}
    keys.forEach(touch); fim(); render();});
  document.addEventListener('keydown',tecla,true);
  document.body.appendChild(w); q('ecDesc').focus();
}
/* janela para editar um cartão: nome, fechamento, vencimento, limite e dinheiro separado */
function janelaEditarCartao(id){
  const novo=!id, k=novo?{nome:'',fecha:'',vence:'',limite:null,cor:CORES_CARTAO[CARTOES.length%12][0]}:CARTOES.find(z=>z.id===id); if(!k) return;
  const ant=document.activeElement, w=document.createElement('div'); w.className='modal-fundo';
  w.innerHTML=`<form class="modal modal-lista modal-edit" role="dialog" aria-modal="true" aria-labelledby="ekT" novalidate>
    <div class="sj-top"><div><h2 id="ekT">${novo?'Novo cartão':'Editar cartão'}</h2><div class="note">${novo?'Você vai precisar do dia em que a fatura fecha e do dia em que ela vence':esc(k.nome)}</div></div><button type="button" class="sj-x" data-r="0" aria-label="Fechar">×</button></div>
    <div class="ed-grid">
      <div class="ed-full ek-prev" id="ekPrev" aria-hidden="true"></div>
      <label class="ed-full">Nome<input class="field" id="ekNome" value="${esc(k.nome)}" placeholder="Ex.: Nubank" required></label>
      <label>Fecha dia<input class="field" id="ekFecha" type="number" inputmode="numeric" min="1" max="31" value="${k.fecha}" required></label>
      <label>Vence dia<input class="field" id="ekVence" type="number" inputmode="numeric" min="1" max="31" value="${k.vence}" required></label>
      <label class="ed-full">Limite do cartão (R$)<input class="field" id="ekLim" inputmode="decimal" autocomplete="off" value="${hide()||!k.limite?'':fmtMoeda(k.limite)}" placeholder="Opcional (ex.: 5.000,00)"></label>
      <div class="ed-full form-lab">Cor do cartão${corPick('ekCor',corCartao(k)[0],corCartao(k)[0]==='#'?k.cor:'')}</div>
      <label class="sepbox ed-full" for="ekSep"><input type="checkbox" id="ekSep" ${k.separa?'checked':''}><span><b>Separo o dinheiro na hora da compra</b><span class="note">Para cartões com cashback, pontos ou milhas. Liga a caixinha "Já separei o dinheiro desta compra" nas compras à vista deste cartão.</span></span></label>
    </div>
    ${novo?'':'<div class="note">Mudar o fechamento ou o vencimento vale para as próximas compras. As que já foram lançadas continuam nas faturas onde estão.</div>'}
    <div class="modal-bt"><button type="button" class="btn cancela" data-r="0">Cancelar</button><button type="submit" class="btn">${novo?'Salvar cartão':'Salvar'}</button></div></form>`;
  const fim=()=>{document.removeEventListener('keydown',tecla,true);w.remove();ant&&ant.focus&&ant.isConnected&&ant.focus();};
  const tecla=e=>{if(e.key==='Escape'){e.preventDefault();fim();}};
  const q=i=>w.querySelector('#'+i);
  /* desenho do cartão mudando enquanto a pessoa preenche */
  const previa=()=>{const cor=corEscolhida(w,'ekCor'), cc=corCartao({cor}), lt=parseBR(q('ekLim').value), ve=+q('ekVence').value;
    q('ekPrev').innerHTML=`<div class="ccard${corClara(cc)?' claro':''}" style="--c1:${cc[2]};--c2:${cc[3]}"><span class="cc-top"><span class="cc-nome">${esc(q('ekNome').value.trim()||'Nome do cartão')}</span><span class="cc-chip"></span></span><span class="cc-mid"><span class="cc-lbl">Limite</span><span class="cc-val">${lt?brl(lt):hide()&&k.limite?brl(k.limite):'Não informado'}</span></span><span class="cc-bot"><span>${ve>=1&&ve<=31?`Vence todo dia ${ve}`:'Vencimento'}</span></span></div>`;};
  w.addEventListener('input',e=>{if(e.target.type==='color'){const l=e.target.closest('.corsua'),v=e.target.value,rd=l.querySelector('[type=radio]');rd.value=v;rd.checked=true;l.style.setProperty('--c1',v);l.style.setProperty('--c2',corPropria(v)[3]);}previa();});
  w.addEventListener('change',previa); previa();
  w.addEventListener('click',e=>{if(e.target.closest('[data-r]')||e.target===w)fim();});
  w.querySelector('form').addEventListener('submit',e=>{e.preventDefault();
    const nome=q('ekNome').value.trim(), fe=+q('ekFecha').value, ve=+q('ekVence').value, lt=q('ekLim').value.trim();
    if(!nome){avisoCampo(q('ekNome'),'Escreva o nome do cartão (ex.: Nubank).');return;}
    if(CARTOES.some(z=>z.id!==id&&(!z.dono||!window.CDONO||z.dono===CDONO)&&z.nome.toLowerCase()===nome.toLowerCase())){avisoCampo(q('ekNome'),'Já existe outro cartão com esse nome.');return;}
    if(!(fe>=1&&fe<=31&&Number.isInteger(fe))){avisoCampo(q('ekFecha'),'Escolha um dia de 1 a 31.');return;}
    if(!(ve>=1&&ve<=31&&Number.isInteger(ve))){avisoCampo(q('ekVence'),'Escolha um dia de 1 a 31.');return;}
    k.nome=nome; k.fecha=fe; k.vence=ve;
    if(novo){k.id=uid();CARTOES.push(k);}
    if(!(hide()&&!lt)) k.limite=lt?parseBR(lt)||null:null;
    if(q('ekSep').checked) k.separa=true; else delete k.separa;
    const nc=corEscolhida(w,'ekCor'); if(nc) k.cor=nc;
    touch('cartoes'); fim(); render(); if(novo) showBanner(`Cartão "${nome}" cadastrado.`);});
  document.addEventListener('keydown',tecla,true);
  document.body.appendChild(w); q('ekNome').focus();
}
const ICO_LIXO_MINI='<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>';
const ICO_EDIT_MINI='<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
/* onde a categoria aparece: lançamentos do mês (tipo da lista) e, se for de despesa, compras nos cartões */
function usoCat(tipo,c){let n=0;for(const y in Y){Y[y].months.forEach(ms=>ms.forEach(x=>{if(x.tipo===tipo&&x.cat===c)n++;}));if(tipo==='Despesa')Y[y].cc.forEach(cc=>cc.compras.forEach(x=>{if(x.cat===c)n++;}));}return n;}
function renomearCat(tipo,velho,novo){
  const keys=new Set();
  for(const y in Y){
    Y[y].months.forEach((ms,m)=>ms.forEach(x=>{if(x.tipo===tipo&&x.cat===velho){if(!('fixo' in x))x.fixo=regraFixo(x);x.cat=novo;keys.add(monthKey(+y,m));}}));
    if(tipo==='Despesa') Y[y].cc.forEach((cc,m)=>cc.compras.forEach(x=>{if(x.cat===velho){x.cat=novo;keys.add(ccKey(+y,m));}}));
  }
  const st=settings(), ex=JSON.parse(JSON.stringify(st.catsExtra||{})), oc=JSON.parse(JSON.stringify(st.catsOcultas||{})), rn=JSON.parse(JSON.stringify(st.catsRenomeadas||{}));
  const jaExiste=cats(tipo).some(c=>c!==velho&&c===novo);
  if((ex[tipo]||[]).includes(velho)) ex[tipo]=ex[tipo].filter(c=>c!==velho); else oc[tipo]=[...new Set([...(oc[tipo]||[]),velho])];
  if(!jaExiste){ if((oc[tipo]||[]).includes(novo)) oc[tipo]=oc[tipo].filter(c=>c!==novo); else if(!(CATS_PADRAO[tipo]||[]).includes(novo)) ex[tipo]=[...(ex[tipo]||[]),novo]; }
  rn[tipo]=Object.assign({},rn[tipo]||{},{[velho]:novo}); delete rn[tipo][novo];
  setSetting({catsExtra:ex,catsOcultas:oc,catsRenomeadas:rn});
  keys.forEach(k=>touch(k)); return keys.size;
}
function janelaRenomearCat(tipo,velho){
  const n=usoCat(tipo,velho), ant=document.activeElement, w=document.createElement('div'); w.className='modal-fundo';
  w.innerHTML=`<form class="modal modal-lista modal-edit" role="dialog" aria-modal="true" aria-labelledby="rcT" novalidate>
    <div class="sj-top"><div><h2 id="rcT">Renomear categoria</h2><div class="note">${tipo==='Despesa'?'Categoria de despesa':'Categoria de renda'}: ${esc(velho)}</div></div><button type="button" class="sj-x" data-r="0" aria-label="Fechar">×</button></div>
    <div class="ed-grid"><label class="ed-full">Novo nome<input class="field" id="rcNome" value="${esc(velho)}" maxlength="40" required></label></div>
    <div class="note" id="rcNota"></div>
    <div class="modal-bt"><button type="button" class="btn cancela" data-r="0">Cancelar</button><button type="submit" class="btn" id="rcOk">Renomear</button></div></form>`;
  const fim=()=>{document.removeEventListener('keydown',tecla,true);w.remove();ant&&ant.focus&&ant.isConnected&&ant.focus();};
  const tecla=e=>{if(e.key==='Escape'){e.preventDefault();fim();}};
  const q=i=>w.querySelector('#'+i);
  const outra=v=>cats(tipo).find(c=>c!==velho&&c.toLowerCase()===v.toLowerCase());
  const nota=()=>{const v=q('rcNome').value.trim(), o=v&&outra(v);
    const uso=n?`${n===1?'1 lançamento ou compra usa':`${n} lançamentos e compras usam`} "${velho}", em todos os meses e anos.`:`Nenhum lançamento usa "${velho}" ainda.`;
    q('rcNota').textContent=o?`Já existe a categoria "${o}". Ao salvar, as duas viram uma só: tudo o que está em "${velho}" passa para "${o}" e "${velho}" sai da lista. ${uso}`:`${uso}${n?' Todos passam para o novo nome.':''}`;
    q('rcOk').textContent=o?'Juntar categorias':'Renomear';};
  q('rcNome').addEventListener('input',nota); nota();
  w.addEventListener('click',e=>{if(e.target.closest('[data-r]')||e.target===w)fim();});
  w.querySelector('form').addEventListener('submit',e=>{e.preventDefault();
    let v=q('rcNome').value.trim().replace(/\s+/g,' ');
    if(!v){avisoCampo(q('rcNome'),'Escreva o novo nome da categoria.');return;}
    if(v===velho){fim();return;}
    if(v==='Cartão de crédito'){avisoCampo(q('rcNome'),'Esse nome é reservado para as faturas lançadas inteiras.');return;}
    const o=outra(v); if(o) v=o;
    renomearCat(tipo,velho,v); fim(); render();
    showBanner(o?`"${velho}" foi juntada com "${v}".`:`Categoria renomeada: "${velho}" agora é "${v}".`);});
  document.addEventListener('keydown',tecla,true);
  document.body.appendChild(w); q('rcNome').select();
}
/* janela com os reembolsos (compras de outras pessoas nos cartões) da fatura do mês */
const ICO_PDF='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 18v-6M9.5 15.5 12 18l2.5-2.5"/></svg>';
/* ---------- PDF simples (sem bibliotecas): texto em Helvetica, páginas A4 ---------- */
const PDF_LARG=(()=>{const w={};' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~'.split('').forEach((c,i)=>{w[c]=[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584][i];});return w;})();
/* a letra do PDF não tem emoji: eles saem, em vez de virar "?" */
function pdfLimpo(t){t=String(t??'').normalize('NFC');return /[^\u0000-\u00ff–—·“”‘’…€]/.test(t)?t.replace(/[\ud800-\udfff\u200b-\u200d\ufe0e\ufe0f\u2190-\u21ff\u2300-\u27bf\u2900-\u2bff\u3030\u303d]/g,'').replace(/ {2,}/g,' ').trim():t;}
function pdfTxtW(t,tam,neg){t=pdfLimpo(t);let w=0;for(const ch of t){const b=ch.normalize('NFD')[0];w+=PDF_LARG[b]||(ch==='–'?556:ch==='·'||ch==='\u00a0'?278:556);}return w*tam/1000*(neg?1.06:1);}
function pdfEsc(t){const m={'–':'\x96','—':'\x97','·':'\xb7','“':'\x93','”':'\x94','‘':'\x91','’':'\x92','…':'\x85','€':'\x80'};let o='';for(const ch of pdfLimpo(t)){let c=m[ch]||ch;if(c.charCodeAt(0)>255)c='?';if(c==='('||c===')'||c==='\\')c='\\'+c;o+=c;}return o;}
function pdfCorta(t,tam,max,neg){t=pdfLimpo(t);if(pdfTxtW(t,tam,neg)<=max)return t;while(t.length>1&&pdfTxtW(t+'…',tam,neg)>max)t=t.slice(0,-1);return t.trimEnd()+'…';}
function pdfMontar(paginas){/* paginas: array de strings de conteúdo */
  const objs=[]; const add=s=>{objs.push(s);return objs.length;};
  add('<< /Type /Catalog /Pages 2 0 R >>'); add('PAGES');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const kids=[]; paginas.forEach(c=>{const ci=add(`<< /Length ${c.length} >>\nstream\n${c}\nendstream`);kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${ci} 0 R >>`));});
  objs[1]=`<< /Type /Pages /Kids [${kids.map(k=>k+' 0 R').join(' ')}] /Count ${kids.length} >>`;
  let out='%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'; const off=[];
  objs.forEach((o,i)=>{off.push(out.length);out+=`${i+1} 0 obj\n${o}\nendobj\n`;});
  const xref=out.length; out+=`xref\n0 ${objs.length+1}\n0000000000 65535 f \n`+off.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('');
  out+=`trailer\n<< /Size ${objs.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const u=new Uint8Array(out.length); for(let i=0;i<out.length;i++)u[i]=out.charCodeAt(i)&255; return u;
}
/* Relatórios: quem usa sozinho vê tudo como seu. A gestão conjunta troca comVisaoDe e preenche REL */
let comVisaoDe=(y,m,f)=>f(), REL=null;   // REL: {txt, casal, nomes, arq, saldo, enviado, aPagar, dono(x), banco(b), secoes}
const relNome=()=>REL&&REL.casal?REL.nomes:(settings().nome||'').trim(), relSub=t=>t+(REL?' · '+REL.txt:''), relArq=()=>REL?' - '+REL.arq:'';
const nomeCartaoTxt=id=>{const n=nomeCartao(id);return /^cart[aã]o\b/i.test(n)?n:'Cartão '+n;};
function pdfReembolso(y,m,pessoa){
  const xs=itensReembolso(y,m).filter(x=>x.pessoa===pessoa).sort((a,b)=>(a.fonte===b.fonte?0:a.fonte==='mes'?-1:1)||(a.data||'').localeCompare(b.data||''));
  if(!xs.length) return;
  const nome=relNome(), tot=xs.reduce((a,x)=>a+x.valor,0), rec=xs.filter(x=>x.recebido).reduce((a,x)=>a+x.valor,0), falta=tot-rec;
  const hoje=new Date(), hj=`${pad2(hoje.getDate())}/${pad2(hoje.getMonth()+1)}/${hoje.getFullYear()}`, mesTxt=`${MESL[m]} de ${y}`;
  const V=n=>'R$ '+Number(n).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
  const pags=[]; let c='', yy=0;
  const T=(x,y0,t,tam,neg,cor)=>{c+=`BT ${cor||'0.08 0.14 0.11'} rg /${neg?'F2':'F1'} ${tam} Tf ${x.toFixed(1)} ${y0.toFixed(1)} Td (${pdfEsc(t)}) Tj ET\n`;};
  const TD=(xd,y0,t,tam,neg,cor)=>T(xd-pdfTxtW(t,tam,neg),y0,t,tam,neg,cor);
  const L=(x1,y1,x2,y2,cor,lw)=>{c+=`${cor||'0.85 0.88 0.86'} RG ${lw||0.6} w ${x1} ${y1} m ${x2} ${y2} l S\n`;};
  const RET=(x,y0,w,h,cor)=>{c+=`${cor} rg ${x} ${y0} ${w} ${h} re f\n`;};
  const cabec=(primeira)=>{c=''; RET(0,762,595,80,'0.122 0.373 0.275'); RET(0,759,595,3,'1 0.76 0.24');
    c+=pdfLogo(40,783,38); T(90,808,'Meu Bolso',20,true,'1 1 1'); T(90,788,'Resumo de reembolso',11,false,'0.85 0.93 0.89');
    TD(555,808,hj,10,false,'0.85 0.93 0.89');
    yy=730;
    if(primeira){T(40,yy,`Reembolso de ${pessoa}`,18,true); yy-=22;
      T(40,yy,(nome?`Valores que ${pessoa} tem a devolver a ${nome}, referentes a ${mesTxt}.`:`Valores que ${pessoa} tem a devolver, referentes a ${mesTxt}.`),10.5,false,'0.3 0.36 0.33'); yy-=15;
      {const tC=xs.some(x=>x.fonte==='cc'), tM=xs.some(x=>x.fonte==='mes');
       T(40,yy,tC&&tM?`Inclui despesas pagas para ${pessoa} e compras feitas no cartão de crédito em nome de ${pessoa}.`:tC?`Compras feitas no cartão de crédito em nome de ${pessoa}.`:`Despesas pagas para ${pessoa}.`,10.5,false,'0.3 0.36 0.33');} yy-=30;}
    // cabeçalho da tabela
    RET(40,yy-6,515,22,'0.93 0.96 0.94');
    T(48,yy+1,'DATA',8.5,true,'0.3 0.36 0.33'); T(110,yy+1,'DESCRIÇÃO',8.5,true,'0.3 0.36 0.33'); T(285,yy+1,'ORIGEM',8.5,true,'0.3 0.36 0.33'); TD(470,yy+1,'VALOR',8.5,true,'0.3 0.36 0.33'); T(485,yy+1,'SITUAÇÃO',8.5,true,'0.3 0.36 0.33');
    yy-=26;};
  const rodape=(n)=>{L(40,52,555,52); T(40,38,'Gerado pelo app Meu Bolso',8.5,false,'0.45 0.5 0.47'); TD(555,38,`Página ${n}`,8.5,false,'0.45 0.5 0.47');};
  cabec(true);
  xs.forEach(x=>{
    if(yy<150){rodape(pags.length+1);pags.push(c);cabec(false);}
    const d=x.data?fmtData(x.data):'—';
    const vt=V(x.valor), maxO=470-pdfTxtW(vt,10,true)-12-285;
    const og1=x.fonte==='cc'?x.orig0:'Despesa do mês', og2=x.parte?`parte de ${V(x.parte)}`:'';
    T(48,yy,d,10); T(110,yy,pdfCorta(x.desc,10,168,true),10,true); T(285,yy,pdfCorta(og1,10,maxO),10);
    if(og2) T(285,yy-11,pdfCorta(og2,8.5,maxO),8.5,false,'0.45 0.5 0.47');
    TD(470,yy,vt,10,true); T(485,yy,x.recebido?'Recebido':'A receber',9.5,false,x.recebido?'0.1 0.5 0.32':'0.62 0.42 0.05');
    const h=og2?11:0; L(40,yy-9-h,555,yy-9-h); yy-=24+h;});
  if(yy<170){rodape(pags.length+1);pags.push(c);cabec(false);yy=700;}
  yy-=8; RET(325,yy-70,230,82,'0.95 0.97 0.96');
  T(338,yy-8,'Total',10.5,false,'0.3 0.36 0.33'); TD(545,yy-8,V(tot),10.5,true);
  T(338,yy-28,'Já recebido',10.5,false,'0.3 0.36 0.33'); TD(545,yy-28,V(rec),10.5,true,'0.1 0.5 0.32');
  L(338,yy-40,545,yy-40,'0.8 0.85 0.82');
  T(338,yy-60,'Valor a pagar',12,true); TD(545,yy-60,V(falta),13,true,falta>0.004?'0.122 0.373 0.275':'0.1 0.5 0.32');
  T(40,yy-8,`${xs.length} ${xs.length===1?'item':'itens'}`,10.5,false,'0.3 0.36 0.33');
  if(falta<=0.004) T(40,yy-28,'Tudo já foi pago. Obrigado!',10.5,true,'0.1 0.5 0.32');
  rodape(pags.length+1); pags.push(c);
  const bytes=pdfMontar(pags), nomeArq=`Reembolso ${pessoa} - ${MESL[m]} ${y}.pdf`.replace(/[\\/:*?"<>|]/g,'');
  const arq=new File([bytes],nomeArq,{type:'application/pdf'});
  const baixar=()=>{const u=URL.createObjectURL(arq),a=document.createElement('a');a.href=u;a.download=nomeArq;a.rel='noopener';a.style.display='none';document.body.appendChild(a);a.click();setTimeout(()=>{a.remove();URL.revokeObjectURL(u);},30000);showBanner(`PDF "${nomeArq}" baixado.`);};
  if(matchMedia('(pointer:coarse)').matches&&navigator.canShare&&navigator.canShare({files:[arq]})){
    navigator.share({files:[arq],title:nomeArq,text:`Reembolso – ${mesTxt}: ${V(falta)} a pagar.`}).catch(e=>{if(e&&e.name!=='AbortError')baixar();});
  } else baixar();
}
function pad2(n){return String(n).padStart(2,'0');}
/* de quem é um reembolso lançado no mês: o campo "De quem?" ou, nos antigos, o nome no começo da descrição */
const REEMB_NAO_NOME=new Set(['cartão','cartao','fatura','reembolso','pix','transferência','transferencia','saldo','conta']);
function pessoaReemb(x){
  if(x.quem&&x.quem.trim()) return x.quem.trim();
  const d=(x.desc||'').trim(), tk=d.split(/\s+/), t0=(tk[0]||'').replace(/[–\-:,]+$/,'');
  if(!t0||REEMB_NAO_NOME.has(t0.toLowerCase())) return '';
  const cartoes=new Set(CARTOES.map(k=>(k.nome||'').split(/\s+/)[0].toLowerCase()));
  if(tk.length>1&&cartoes.has((tk[1]||'').replace(/[–\-:,]+$/,'').toLowerCase())) return t0;
  const mt=d.match(/^(\S+)\s+[–-]\s+\S/); if(mt&&!REEMB_NAO_NOME.has(mt[1].toLowerCase())) return mt[1];
  return '';
}
/* tudo o que alguém tem a te devolver no mês: compras de outras pessoas nos cartões + reembolsos lançados no mês */
function itensReembolso(y,m){
  const Yy=yr(y), o=[];
  Yy.cc[m].compras.filter(x=>x.terceiro).forEach(x=>o.push({id:x.id,fonte:'cc',pessoa:x.quem||'Outra pessoa',desc:x.desc+(x.total>1?` ${x.parcela}/${x.total}`:''),data:x.data||'',origem:nomeCartaoTxt(x.cartao)+(x.rv!=null&&vReemb(x)<(Number(x.valor)||0)-0.004?` · parte de ${brl(x.valor)}`:''),orig0:nomeCartaoTxt(x.cartao),parte:x.rv!=null&&vReemb(x)<(Number(x.valor)||0)-0.004?Number(x.valor)||0:0,ref:x,valor:vReemb(x),recebido:!!x.recebido}));
  Yy.months[m].filter(x=>x.tipo==='Reembolso').forEach(x=>o.push({id:x.id,fonte:'mes',pessoa:pessoaReemb(x),desc:x.desc,data:x.data||'',origem:'Lançado no mês',orig0:'Lançado no mês',parte:0,ref:x,valor:Number(x.valor)||0,recebido:!!x.pago}));
  return o;
}
/* ===== Reserva das faturas: tudo o que está guardado (separado pela pessoa + devolvido por outras) e o que falta ===== */
function itensReserva(y,m){const Yy=yr(y),c=Yy.cc[m];
  return CARTOES.filter(k=>c.compras.some(x=>x.cartao===k.id&&(k.separa||naCaixinha(x)>0))).map(k=>{const L=c.compras.filter(x=>x.cartao===k.id),it=[];
    L.forEach(x=>{const v=Number(x.valor)||0,g=guardado(x),t=x.terceiro&&!x.sep&&!g?vReemb(x):0,add=(tipo,valor)=>{valor=cents(valor);if(valor>0.004)it.push({x,tipo,valor});};
      if(g)add('dev',g);if(x.sep)add('sep',v-g);if(t)add(x.recebido?'saldo':'pend',t);if(!x.sep)add('falta',v-g-t);});
    const s=t=>cents(it.reduce((a,i)=>a+(i.tipo===t?i.valor:0),0));
    return {y,m,k,pago:!!(c.faturas[k.id]||{}).pago,total:cents(L.reduce((a,x)=>a+(Number(x.valor)||0),0)),itens:it,sep:s('sep'),dev:s('dev'),saldo:s('saldo'),pend:s('pend'),falta:s('falta')};});}
/* a fatura do mês aberto e todas as que ainda não foram pagas e já têm dinheiro guardado ou reembolso */
function reservas(y,m){const o=[];Object.keys(Y).map(Number).concat(Y[y]?[]:[y]).sort((a,b)=>a-b).forEach(yy=>{for(let mm=0;mm<12;mm++)itensReserva(yy,mm).forEach(f=>{if((yy===y&&mm===m)||(!f.pago&&f.sep+f.dev+f.saldo+f.pend>0.004))o.push(f);});});return o;}
function htmlReserva(y,m){
  const F=reservas(y,m),ab=F.filter(f=>!f.pago),s=c=>cents(ab.reduce((a,f)=>a+f[c],0)),sep=s('sep'),dev=s('dev');
  const G=[['sep','Separado por você'],['dev','Devolvido por outras pessoas e guardado'],['saldo','Devolvido, mas ainda no saldo'],['pend','A receber'],['falta','Falta separar (sua parte)']];
  const lin=(f,i)=>{const x=i.x,b=i.tipo==='saldo'?['g','Guardar']:i.tipo==='pend'?['r','A receber']:i.tipo==='falta'&&x.total===1?['s','Separar']:null;
    return `<li><div><b>${esc(x.desc)}${x.total>1?` ${x.parcela}/${x.total}`:''}</b><div class="note">${x.data?fmtData(x.data):'sem data'}${x.terceiro&&i.tipo!=='sep'&&i.tipo!=='falta'?' · '+esc(x.quem||'outra pessoa'):''}${i.valor<(Number(x.valor)||0)-0.004?` · parte de ${brl(x.valor)}`:''}</div></div><div class="rb-dir"><span class="sj-v">${brl(i.valor)}</span>${b?`<button type="button" class="chip rs-b" data-rs="${b[0]}|${f.y}|${f.m}|${esc(x.id)}">${b[1]}</button>`:''}</div></li>`;};
  return `<div class="rb-tot rs-tot"><div><span>Separado por você</span><b>${brl(sep)}</b></div><div><span>Devolvido por outros</span><b>${brl(dev)}</b></div><div class="pos"><span>Total guardado</span><b>${brl(cents(sep+dev))}</b></div></div>
    <div class="rb-lista rs-lista">${F.length?F.map(f=>{const g=cents(f.sep+f.dev);return `<section class="rs-f" style="--c1:${corCartao(f.k)[2]}"><div class="rs-h"><b><span class="ccdot" aria-hidden="true"></span>${esc(f.k.nome)}</b><span class="note">Fatura de ${MESL[f.m]}${f.y!==HOJE_ANO?'/'+f.y:''} · vence ${String(f.k.vence).padStart(2,'0')}/${pad(f.m)}</span></div>
      <div class="limbar"><div class="fill ok" style="width:${f.total?Math.min(100,g/f.total*100):0}%"></div></div><div class="rs-r"><b>${brl(g)}</b> ${f.pago?'usados para pagar a fatura':'guardados'} <span class="note">de ${brl(f.total)}</span></div>
      ${G.map(([t,n])=>{const l=f.itens.filter(i=>i.tipo===t).sort((a,b)=>(a.x.data||'').localeCompare(b.x.data||''));return l.length&&!(f.pago&&t==='falta')?`<div class="rs-g ${t==='sep'||t==='dev'?'dentro':''}"><span>${n}</span><b>${brl(f[t])}</b></div><ul class="sj-lista">${l.map(i=>lin(f,i)).join('')}</ul>`:'';}).join('')}</section>`;}).join(''):'<div class="note" style="padding:12px 0">Nada guardado para as faturas ainda. Ligue "Separo o dinheiro na hora da compra" no lápis do cartão, na aba Cartões.</div>'}
    <div class="note">O total soma só as faturas que ainda não foram pagas. Ele deve bater com o que você tem na caixinha e nas contas que pagam os cartões.</div></div>`;}
/* ===== Gasto real item por item: cada despesa com o que outra pessoa devolve e "sua parte" ===== */
const normDesc=t=>String(t||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim();
/* liga os reembolsos da aba Mês às despesas do mesmo mês: pela ligação feita no app, pela escolha manual ("de") ou pelo nome */
function ligarReembolsos(lista){
  const desp=lista.filter(x=>x.tipo==='Despesa'), rems=lista.filter(x=>x.tipo==='Reembolso'), liga=new Map(), sobra=[];
  const usa=(r,d)=>{liga.set(d.id,(liga.get(d.id)||[]).concat(r));};
  rems.forEach(r=>{
    if(r.de==='-'){sobra.push(r);return;}
    let d=r.de?desp.find(z=>z.id===r.de):null;
    if(!d&&r.vinc) d=desp.find(z=>z.id===r.vinc);
    if(!d) d=desp.find(z=>z.reemb===r.id);
    if(!d){ const partes=String(r.desc||'').split(/\s+[–-]\s+/); const alvo=normDesc(partes.length>1?partes.slice(1).join(' – '):'');
      if(alvo){ const nd=z=>normDesc(z.desc), resta=z=>(Number(z.valor)||0)-(liga.get(z.id)||[]).reduce((a,q)=>a+(Number(q.valor)||0),0);
        const cand=[...desp.filter(z=>nd(z)===alvo),...desp.filter(z=>nd(z)!==alvo&&nd(z).startsWith(alvo)),...desp.filter(z=>nd(z)!==alvo&&!nd(z).startsWith(alvo)&&alvo.startsWith(nd(z))&&nd(z).length>=4)];
        d=cand.find(z=>resta(z)>=(Number(r.valor)||0)-0.004)||cand[0]; } }
    d?usa(r,d):sobra.push(r);
  });
  return {liga,sobra};
}
function quemDe(r){return r.quem||String(r.desc||'').split(/\s+[–-]\s+/)[0]||'';}
function gastoRealItens(y,m){
  const Y=yr(y), L=Y.months[m]||[], c=Y.cc[m], out=[]; const {liga,sobra}=ligarReembolsos(L);
  const nomeC=id=>{const k=CARTOES.find(z=>z.id===id);return k?k.nome:'Cartão';};
  L.filter(x=>x.tipo==='Despesa').forEach(x=>{const rs=liga.get(x.id)||[], dev=rs.reduce((a,r)=>a+(Number(r.valor)||0),0);
    out.push({ref:x,desc:x.desc,cat:x.cat,orig:'Lançamento do mês'+(x.data?' · '+fmtData(x.data):''),valor:Number(x.valor)||0,dev,quem:[...new Set(rs.map(quemDe).filter(Boolean))].join(', '),pago:!!x.pago});});
  c.compras.forEach(x=>{ const g=guardado(x); if(x.sep&&!g) return; const dev=x.terceiro?vReemb(x):0;
    out.push({ref:x,desc:x.desc+(x.total>1?` ${x.parcela}/${x.total}`:''),cat:x.cat,orig:nomeC(x.cartao)+(x.data?' · '+fmtData(x.data):''),valor:x.sep?g:Number(x.valor)||0,dev,quem:dev?(x.quem||''):'',pago:!!(c.faturas[x.cartao]||{}).pago});});
  separadasNoMes(y,m).forEach(x=>out.push({ref:x,desc:x.desc,cat:x.cat,orig:nomeC(x.cartao)+' · dinheiro separado'+(x.data?' em '+fmtData(x.data):''),valor:Number(x.valor)||0,dev:0,quem:'',pago:true}));
  /* reembolsos de compras separadas: a compra conta no mês em que foi separada, o reembolso no mês da fatura */
  const extra=c.compras.filter(x=>x.sep&&x.terceiro&&!guardado(x)).map(x=>({desc:'Reembolso de '+x.desc+' (compra separada)',valor:vReemb(x)}));
  const soltos=sobra.map(r=>({desc:r.desc,valor:Number(r.valor)||0})).concat(extra);
  out.forEach(o=>{o.sua=Math.round((o.valor-o.dev)*100)/100;});
  return {itens:out,soltos};
}
function janelaGastoReal(){
  const y=ano, m=cur, ant=document.activeElement, w=document.createElement('div'); w.className='modal-fundo';
  const {itens,soltos}=gastoRealItens(y,m);
  const tot=itens.reduce((a,x)=>a+x.valor,0), dev=itens.reduce((a,x)=>a+x.dev,0)+soltos.reduce((a,x)=>a+x.valor,0), sua=tot-dev;
  const meus=itens.filter(x=>x.sua>0.004).sort((a,b)=>b.sua-a.sua), deles=itens.filter(x=>x.sua<=0.004).sort((a,b)=>b.valor-a.valor);
  const linha=x=>`<li class="gr-li"><div class="gr-d"><b>${esc(x.desc)}</b><div class="note">${esc(x.cat||'')} · ${esc(x.orig)}${x.pago?'':' · <span class="gr-pend">a pagar</span>'}</div>
      ${x.dev>0.004?`<div class="gr-conta note">${brl(x.valor)} − ${brl(x.dev)}${x.quem?' que '+esc(x.quem)+' paga':' de reembolso'}</div>`:''}</div>
      <div class="gr-v"><b>${brl(x.sua)}</b>${x.dev>0.004?'<span class="note">sua parte</span>':''}</div></li>`;
  w.innerHTML=`<div class="modal modal-lista gr-modal" role="dialog" aria-modal="true" aria-labelledby="grT">
    <div class="sj-top"><div><h2 id="grT">Seu gasto real – ${MESL[m]}${y!==HOJE_ANO?'/'+y:''}</h2><div class="note">Cada despesa uma vez só, já sem o que outra pessoa te devolve. O maior gasto seu aparece primeiro.</div></div><button class="sj-x" data-r="0" aria-label="Fechar">×</button></div>
    <div class="gr-tot"><div><span>Despesas</span><b>${brl(tot)}</b></div><div><span>Devolvem a você</span><b>− ${brl(dev)}</b></div><div class="gr-sua"><span>Seu gasto real</span><b>${brl(sua)}</b></div></div>
    <ul class="sj-lista gr-lista">${meus.map(linha).join('')||'<li class="note">Nenhum gasto seu neste mês.</li>'}</ul>
    ${deles.length?`<details class="gr-deles"><summary><span>Pagos 100% por outra pessoa <span class="note">(${deles.length} ${deles.length>1?'itens':'item'})</span></span><b>${brl(deles.reduce((a,x)=>a+x.valor,0))}</b></summary><ul class="sj-lista gr-lista">${deles.map(linha).join('')}</ul></details>`:''}
    ${soltos.length?`<details class="gr-deles"><summary><span>Reembolsos sem despesa ligada <span class="note">(descontados do total)</span></span><b>− ${brl(soltos.reduce((a,x)=>a+x.valor,0))}</b></summary><ul class="sj-lista gr-lista">${soltos.map(x=>`<li class="gr-li"><div class="gr-d"><b>${esc(x.desc)}</b><div class="note">Para ligar a uma despesa, abra este reembolso pelo lápis e escolha "Reembolso de qual despesa?".</div></div><div class="gr-v"><b>− ${brl(x.valor)}</b></div></li>`).join('')}</ul></details>`:''}
    <div class="note">Inclui o que ainda está a pagar. Compras do cartão entram no mês da fatura; compras com dinheiro separado, no mês em que você separou.</div>
    <div class="modal-bt gr-bt"><button class="btn ghost gr-pdf" data-grpdf="1">${ICO_PDF}<span>PDF</span></button><button class="btn" data-r="0">Fechar</button></div></div>`;
  const fim=()=>{document.removeEventListener('keydown',tecla,true);w.remove();ant&&ant.focus&&ant.isConnected&&ant.focus();};
  const tecla=e=>{if(e.key==='Escape'){e.preventDefault();fim();}};
  w.addEventListener('click',e=>{
    if(e.target.closest('[data-grpdf]')){pdfGastoReal(y,m);return;}
    if(e.target.closest('[data-r]')||e.target===w)fim();});
  document.addEventListener('keydown',tecla,true);
  document.body.appendChild(w); w.querySelector('.sj-x').focus();
}
function pdfGastoReal(y,m){
  const {itens,soltos}=gastoRealItens(y,m);
  const tot=itens.reduce((a,x)=>a+x.valor,0), dev=itens.reduce((a,x)=>a+x.dev,0)+soltos.reduce((a,x)=>a+x.valor,0), sua=tot-dev;
  const meus=itens.filter(x=>x.sua>0.004).sort((a,b)=>b.sua-a.sua), deles=itens.filter(x=>x.sua<=0.004).sort((a,b)=>b.valor-a.valor);
  const cs=!!(REL&&REL.casal), nome=cs?'vocês':(settings().nome||'').trim(), dv=cs?'Devolvem a vocês':'Devolvem a você', gr=cs?'Gasto real do casal':'Seu gasto real', hoje=new Date(), hj=`${pad2(hoje.getDate())}/${pad2(hoje.getMonth()+1)}/${hoje.getFullYear()}`, mesTxt=`${MESL[m]} de ${y}`;
  const V=n=>(n<0?'- ':'')+'R$ '+Math.abs(Number(n)).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
  const CINZA='0.45 0.5 0.47', SUAVE='0.3 0.36 0.33', VERDE='0.122 0.373 0.275';
  const pags=[]; let c='', yy=0;
  const T=(x,y0,t,tam,neg,cor)=>{c+=`BT ${cor||'0.08 0.14 0.11'} rg /${neg?'F2':'F1'} ${tam} Tf ${x.toFixed(1)} ${y0.toFixed(1)} Td (${pdfEsc(t)}) Tj ET\n`;};
  const TD=(xd,y0,t,tam,neg,cor)=>T(xd-pdfTxtW(t,tam,neg),y0,t,tam,neg,cor);
  const L=(x1,y1,x2,y2,cor,lw)=>{c+=`${cor||'0.85 0.88 0.86'} RG ${lw||0.6} w ${x1} ${y1} m ${x2} ${y2} l S\n`;};
  const RET=(x,y0,w,h,cor)=>{c+=`${cor} rg ${x} ${y0} ${w} ${h} re f\n`;};
  const XV=395, XD=475, XS=555;   /* colunas: valor, devolvem, sua parte (alinhadas à direita) */
  const cabTab=()=>{RET(40,yy-6,515,22,'0.93 0.96 0.94');
    T(48,yy+1,'DESCRIÇÃO',8.5,true,SUAVE); TD(XV,yy+1,'VALOR',8.5,true,SUAVE); TD(XD,yy+1,'DEVOLVEM',8.5,true,SUAVE); TD(XS-8,yy+1,cs?'DE VOCÊS':'SUA PARTE',8.5,true,SUAVE); yy-=26;};
  const cabec=(primeira)=>{c=''; RET(0,762,595,80,VERDE); RET(0,759,595,3,'1 0.76 0.24');
    c+=pdfLogo(40,783,38); T(90,808,'Meu Bolso',20,true,'1 1 1'); T(90,788,relSub('Gasto real do mês'),11,false,'0.85 0.93 0.89'); TD(555,808,hj,10,false,'0.85 0.93 0.89');
    yy=730;
    if(primeira){T(40,yy,`${gr} – ${mesTxt}`,18,true); yy-=22;
      T(40,yy,`Cada despesa aparece uma vez só, já sem o que outra pessoa ${nome?'devolve a '+nome:'devolve'}.`,10.5,false,SUAVE); yy-=15;
      T(40,yy,'Inclui o que ainda está a pagar. Compras do cartão entram no mês da fatura.',10.5,false,SUAVE); yy-=24;
      /* resumo */
      const bx=[[40,'Despesas',V(tot),false],[213,dv,V(-dev),false],[386,gr,V(sua),true]];
      bx.forEach(([x,l,v,dest])=>{RET(x,yy-40,169,48,dest?'0.88 0.94 0.91':'0.95 0.97 0.96'); T(x+10,yy-8,l,9.5,false,SUAVE); T(x+10,yy-28,v,dest?14:12.5,true,dest?VERDE:undefined);});
      yy-=66;}
    cabTab();};
  const rodape=(n)=>{L(40,52,555,52); T(40,38,'Gerado pelo app Meu Bolso',8.5,false,CINZA); TD(555,38,`Página ${n}`,8.5,false,CINZA);};
  const quebra=(h)=>{if(yy-h<70){rodape(pags.length+1);pags.push(c);cabec(false);}};
  const linha=x=>{quebra(34);
    const sub=[REL&&!x.pago?'a pagar':'',REL?REL.dono(x.ref):'',x.cat,REL?x.orig.replace('Lançamento do mês · ',''):x.orig].filter(Boolean).join(' · ')+(x.pago||REL?'':' · a pagar');
    T(48,yy,pdfCorta(x.desc,10,XV-110-48,true),10,true); T(48,yy-12,pdfCorta(sub,8.5,XV-90-48),8.5,false,x.pago?CINZA:'0.62 0.42 0.05');
    TD(XV,yy,V(x.valor),10); if(x.dev>0.004){TD(XD,yy,V(-x.dev),10,false,SUAVE); if(x.quem) TD(XD,yy-12,pdfCorta(x.quem,8.5,70),8.5,false,CINZA);}
    TD(XS-8,yy,V(x.sua),10.5,true,x.sua>0.004?undefined:'0.1 0.5 0.32');
    L(40,yy-19,555,yy-19); yy-=32;};
  const secao=(t,v)=>{quebra(60); yy-=6; RET(40,yy-6,515,22,'0.97 0.98 0.97'); T(48,yy+1,t,10,true,VERDE); if(v!=null) TD(XS-8,yy+1,v,10,true,VERDE); yy-=28;};
  cabec(true);
  meus.forEach(linha);
  if(deles.length){secao(`Pagos 100% por outra pessoa (${deles.length} ${deles.length>1?'itens':'item'})`,V(0)); deles.forEach(linha);}
  if(soltos.length){secao('Reembolsos sem despesa ligada (descontados do total)',V(-soltos.reduce((a,x)=>a+x.valor,0)));
    soltos.forEach(x=>{quebra(26); T(48,yy,pdfCorta(x.desc,10,XD-120,true),10,true); TD(XS-8,yy,V(-x.valor),10.5,true,SUAVE); L(40,yy-10,555,yy-10); yy-=24;});}
  quebra(90); yy-=10; RET(325,yy-58,230,70,'0.95 0.97 0.96');
  T(338,yy-8,'Despesas',10.5,false,SUAVE); TD(545,yy-8,V(tot),10.5,true);
  T(338,yy-26,dv,10.5,false,SUAVE); TD(545,yy-26,V(-dev),10.5,true,SUAVE);
  L(338,yy-36,545,yy-36,'0.8 0.85 0.82');
  T(338,yy-52,gr,12,true); TD(545,yy-52,V(sua),13,true,VERDE);
  T(40,yy-8,`${itens.length} despesas no mês`,10.5,false,SUAVE);
  rodape(pags.length+1); pags.push(c);
  const bytes=pdfMontar(pags), nomeArq=`Gasto real - ${MESL[m]} ${y}${relArq()}.pdf`.replace(/[\\/:*?"<>|]/g,'');
  const arq=new File([bytes],nomeArq,{type:'application/pdf'});
  const baixar=()=>{const u=URL.createObjectURL(arq),a=document.createElement('a');a.href=u;a.download=nomeArq;a.rel='noopener';a.style.display='none';document.body.appendChild(a);a.click();setTimeout(()=>{a.remove();URL.revokeObjectURL(u);},30000);showBanner(`PDF "${nomeArq}" baixado.`);};
  if(matchMedia('(pointer:coarse)').matches&&navigator.canShare&&navigator.canShare({files:[arq]})){
    navigator.share({files:[arq],title:nomeArq,text:`Gasto real – ${mesTxt}: ${V(sua)}.`}).catch(e=>{if(e&&e.name!=='AbortError')baixar();});
  } else baixar();
}
/* ===== Renda item por item (janela do "Ver" no quadro Renda) ===== */
function rendaItens(y,m){
  const L=yr(y).months[m]||[];
  const it=L.filter(x=>x.tipo==='Renda'||x.tipo==='Vale (benefício)').map(x=>({ref:x,desc:x.desc,cat:x.cat,vale:x.tipo==='Vale (benefício)',data:x.data,valor:Number(x.valor)||0,pago:!!x.pago})).sort((a,b)=>b.valor-a.valor);
  const re=itensReembolso(y,m);
  const din=it.filter(x=>!x.vale).reduce((a,x)=>a+x.valor,0), vale=it.filter(x=>x.vale).reduce((a,x)=>a+x.valor,0), rec=it.filter(x=>x.pago).reduce((a,x)=>a+x.valor,0);
  return {it,re,din,vale,tot:din+vale,rec,falta:din+vale-rec,reTot:re.reduce((a,x)=>a+x.valor,0)};
}
function janelaRenda(){
  const y=ano, m=cur, ant=document.activeElement, w=document.createElement('div'); w.className='modal-fundo';
  const R=rendaItens(y,m);
  const sit=x=>`<span class="${x.pago?'pos':'gr-pend'}">${x.pago?'recebido':'a receber'}</span>`;
  w.innerHTML=`<div class="modal modal-lista gr-modal" role="dialog" aria-modal="true" aria-labelledby="rdT">
    <div class="sj-top"><div><h2 id="rdT">Sua renda – ${MESL[m]}${y!==HOJE_ANO?'/'+y:''}</h2><div class="note">Tudo o que entra como renda no mês: salário, comissão, aluguel recebido e vale. A maior entrada aparece primeiro.</div></div><button class="sj-x" data-r="0" aria-label="Fechar">×</button></div>
    <div class="gr-tot"><div><span>Em dinheiro</span><b>${brl(R.din)}</b></div><div><span>Em vale</span><b>${brl(R.vale)}</b></div><div class="gr-sua"><span>Renda total</span><b>${brl(R.tot)}</b></div></div>
    <div class="note rd-sit">Já recebido <b class="pos">${brl(R.rec)}</b>${R.falta>0.004?` · a receber <b>${brl(R.falta)}</b>`:' · tudo recebido'}</div>
    <ul class="sj-lista gr-lista">${R.it.map(x=>`<li class="gr-li"><div class="gr-d"><b>${esc(x.desc)}</b><div class="note">${esc(x.cat||'')}${x.data?' · '+fmtData(x.data):''} · ${sit(x)}</div>${x.vale?'<div class="note">Vale: só para alimentação, fica fora da Sobra e do Saldo agora</div>':''}</div><div class="gr-v"><b>${brl(x.valor)}</b></div></li>`).join('')||'<li class="note">Nenhuma renda lançada neste mês.</li>'}</ul>
    ${R.re.length?`<details class="gr-deles"><summary><span>Reembolsos do mês <span class="note">(não entram na renda)</span></span><b>${brl(R.reTot)}</b></summary><ul class="sj-lista gr-lista">${R.re.map(x=>`<li class="gr-li"><div class="gr-d"><b>${esc(x.desc)}</b><div class="note">${x.pessoa?esc(x.pessoa)+' · ':''}${esc(x.origem)} · <span class="${x.recebido?'pos':'gr-pend'}">${x.recebido?'recebido':'a receber'}</span></div></div><div class="gr-v"><b>${brl(x.valor)}</b></div></li>`).join('')}</ul></details>`:''}
    <div class="modal-bt gr-bt"><button class="btn ghost gr-pdf" data-rdpdf="1">${ICO_PDF}<span>PDF</span></button><button class="btn" data-r="0">Fechar</button></div></div>`;
  const fim=()=>{document.removeEventListener('keydown',tecla,true);w.remove();ant&&ant.focus&&ant.isConnected&&ant.focus();};
  const tecla=e=>{if(e.key==='Escape'){e.preventDefault();fim();}};
  w.addEventListener('click',e=>{
    if(e.target.closest('[data-rdpdf]')){pdfRenda(y,m);return;}
    if(e.target.closest('[data-r]')||e.target===w)fim();});
  document.addEventListener('keydown',tecla,true);
  document.body.appendChild(w); w.querySelector('.sj-x').focus();
}
function pdfRenda(y,m){
  const R=rendaItens(y,m);
  const nome=(settings().nome||'').trim(), cs=!!(REL&&REL.casal), hoje=new Date(), hj=`${pad2(hoje.getDate())}/${pad2(hoje.getMonth()+1)}/${hoje.getFullYear()}`, mesTxt=`${MESL[m]} de ${y}`;
  const V=n=>(n<0?'- ':'')+'R$ '+Math.abs(Number(n)).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
  const CINZA='0.45 0.5 0.47', SUAVE='0.3 0.36 0.33', VERDE='0.122 0.373 0.275', OK='0.1 0.5 0.32', AMAR='0.62 0.42 0.05';
  const pags=[]; let c='', yy=0;
  const T=(x,y0,t,tam,neg,cor)=>{c+=`BT ${cor||'0.08 0.14 0.11'} rg /${neg?'F2':'F1'} ${tam} Tf ${x.toFixed(1)} ${y0.toFixed(1)} Td (${pdfEsc(t)}) Tj ET\n`;};
  const TD=(xd,y0,t,tam,neg,cor)=>T(xd-pdfTxtW(t,tam,neg),y0,t,tam,neg,cor);
  const L=(x1,y1,x2,y2,cor,lw)=>{c+=`${cor||'0.85 0.88 0.86'} RG ${lw||0.6} w ${x1} ${y1} m ${x2} ${y2} l S\n`;};
  const RET=(x,y0,w,h,cor)=>{c+=`${cor} rg ${x} ${y0} ${w} ${h} re f\n`;};
  const XS=430, XV=547;
  const cabTab=()=>{RET(40,yy-6,515,22,'0.93 0.96 0.94'); T(48,yy+1,'DESCRIÇÃO',8.5,true,SUAVE); T(XS,yy+1,'SITUAÇÃO',8.5,true,SUAVE); TD(XV,yy+1,'VALOR',8.5,true,SUAVE); yy-=26;};
  const cabec=(primeira)=>{c=''; RET(0,762,595,80,VERDE); RET(0,759,595,3,'1 0.76 0.24');
    c+=pdfLogo(40,783,38); T(90,808,'Meu Bolso',20,true,'1 1 1'); T(90,788,relSub('Renda do mês'),11,false,'0.85 0.93 0.89'); TD(555,808,hj,10,false,'0.85 0.93 0.89');
    yy=730;
    if(primeira){T(40,yy,`${cs?'Renda do casal':nome?'Renda de '+nome:'Sua renda'} – ${mesTxt}`,18,true); yy-=22;
      T(40,yy,'Salário, comissão, aluguel recebido e vale alimentação lançados no mês.',10.5,false,SUAVE); yy-=24;
      [[40,'Em dinheiro',V(R.din),false],[213,'Em vale',V(R.vale),false],[386,'Renda total',V(R.tot),true]].forEach(([x,l,v,d])=>{RET(x,yy-40,169,48,d?'0.88 0.94 0.91':'0.95 0.97 0.96'); T(x+10,yy-8,l,9.5,false,SUAVE); T(x+10,yy-28,v,d?14:12.5,true,d?VERDE:undefined);});
      yy-=66;}
    cabTab();};
  const rodape=(n)=>{L(40,52,555,52); T(40,38,'Gerado pelo app Meu Bolso',8.5,false,CINZA); TD(555,38,`Página ${n}`,8.5,false,CINZA);};
  const quebra=(h)=>{if(yy-h<70){rodape(pags.length+1);pags.push(c);cabec(false);}};
  const linha=(desc,sub,valor,ok)=>{quebra(34); T(48,yy,pdfCorta(desc,10,XS-60,true),10,true); if(sub) T(48,yy-12,pdfCorta(sub,8.5,XS-60),8.5,false,CINZA);
    T(XS,yy,ok?'Recebido':'A receber',9.5,false,ok?OK:AMAR); TD(XV,yy,V(valor),10.5,true); L(40,yy-19,555,yy-19); yy-=32;};
  const secao=(t,v)=>{quebra(60); yy-=6; RET(40,yy-6,515,22,'0.97 0.98 0.97'); T(48,yy+1,t,10,true,VERDE); if(v!=null) TD(XV,yy+1,v,10,true,VERDE); yy-=28;};
  cabec(true);
  R.it.forEach(x=>linha(x.desc,[x.cat,x.data?fmtData(x.data):'',x.vale?'vale alimentação':'',REL?REL.dono(x.ref):''].filter(Boolean).join(' · '),x.valor,x.pago));
  if(R.re.length){secao('Reembolsos do mês (não entram na renda)',V(R.reTot)); R.re.forEach(x=>linha(x.desc,[x.pessoa,x.orig0,x.parte?`parte de ${V(x.parte)}`:''].filter(Boolean).join(' · '),x.valor,x.recebido));}
  quebra(90); yy-=10; RET(325,yy-58,230,70,'0.95 0.97 0.96');
  T(338,yy-8,'Já recebido',10.5,false,SUAVE); TD(545,yy-8,V(R.rec),10.5,true,OK);
  T(338,yy-26,'A receber',10.5,false,SUAVE); TD(545,yy-26,V(R.falta),10.5,true,R.falta>0.004?AMAR:SUAVE);
  L(338,yy-36,545,yy-36,'0.8 0.85 0.82');
  T(338,yy-52,'Renda total',12,true); TD(545,yy-52,V(R.tot),13,true,VERDE);
  T(40,yy-8,`${R.it.length} ${R.it.length===1?'entrada':'entradas'} de renda`,10.5,false,SUAVE);
  rodape(pags.length+1); pags.push(c);
  const bytes=pdfMontar(pags), nomeArq=`Renda - ${MESL[m]} ${y}${relArq()}.pdf`.replace(/[\\/:*?"<>|]/g,'');
  const arq=new File([bytes],nomeArq,{type:'application/pdf'});
  const baixar=()=>{const u=URL.createObjectURL(arq),a=document.createElement('a');a.href=u;a.download=nomeArq;a.rel='noopener';a.style.display='none';document.body.appendChild(a);a.click();setTimeout(()=>{a.remove();URL.revokeObjectURL(u);},30000);showBanner(`PDF "${nomeArq}" baixado.`);};
  if(matchMedia('(pointer:coarse)').matches&&navigator.canShare&&navigator.canShare({files:[arq]})){
    navigator.share({files:[arq],title:nomeArq,text:`Renda – ${mesTxt}: ${V(R.tot)}.`}).catch(e=>{if(e&&e.name!=='AbortError')baixar();});
  } else baixar();
}
/* ao receber o reembolso de uma compra no cartão: o dinheiro ficou na conta ou guardado para a fatura? */
function perguntaOnde(x){return new Promise(res=>{
  const ant=document.activeElement,w=document.createElement('div');w.className='modal-fundo pg-onde';
  w.innerHTML=`<div class="modal modal-lista" role="dialog" aria-modal="true" aria-labelledby="poT"><div class="sj-top"><div><h2 id="poT">Onde ficou esse dinheiro?</h2><div class="note">${esc(x.quem||'Outra pessoa')} · ${esc(x.desc)} · ${brl(vReemb(x))}</div></div><button type="button" class="sj-x" data-o="" aria-label="Fechar">×</button></div>
    <div class="po-ops"><button type="button" data-o="g">${ICO_COFRE}<span><b>Guardado para a fatura</b><small>Na caixinha ou na conta que paga o cartão. Não entra no saldo.</small></span></button>
    <button type="button" data-o="c">${ICO_REEMB}<span><b>Na conta, junto com o resto</b><small>Entra no saldo agora.</small></span></button></div></div>`;
  const fim=v=>{document.removeEventListener('keydown',tecla,true);w.remove();ant&&ant.isConnected&&ant.focus();res(v);};
  const tecla=e=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();fim('');}};
  w.addEventListener('click',e=>{const b=e.target.closest('[data-o]');if(b)fim(b.dataset.o);else if(e.target===w)fim('');});
  document.addEventListener('keydown',tecla,true);document.body.appendChild(w);w.querySelector('.sj-x').focus();});}
function janelaReembolsos(aba){
  let AB=aba||'reemb'; const temRes=CARTOES.some(k=>k.separa)||reservas(ano,cur).length>0;
  const y=ano, m=cur, ant=document.activeElement, w=document.createElement('div'); w.className='modal-fundo';
  const montar=()=>{
    const lista=itensReembolso(y,m);
    const tot=lista.reduce((a,x)=>a+x.valor,0), rec=lista.filter(x=>x.recebido).reduce((a,x)=>a+x.valor,0);
    const gr={};lista.forEach(x=>{(gr[x.pessoa]=gr[x.pessoa]||[]).push(x);});
    const grupos=Object.entries(gr).sort((a,b)=>(a[0]===''?1:0)-(b[0]===''?1:0)||b[1].reduce((s,x)=>s+x.valor,0)-a[1].reduce((s,x)=>s+x.valor,0));
    w.innerHTML=`<div class="modal modal-lista" role="dialog" aria-modal="true" aria-labelledby="rbT">
      <div class="sj-top"><div><h2 id="rbT">${AB==='res'?'Guardado para as faturas':`Reembolsos de ${MESL[m]}${y!==HOJE_ANO?'/'+y:''}`}</h2><div class="note">${AB==='res'?'O que você separou e o que os outros devolveram, em cada cartão':'O que outras pessoas têm a te devolver: compras feitas para elas nos cartões e reembolsos lançados no mês'}</div></div><button class="sj-x" data-r="0" aria-label="Fechar">×</button></div>
      ${temRes?`<div class="seg rs-seg" role="group" aria-label="O que mostrar"><button type="button" class="${AB==='reemb'?'on':''}" aria-pressed="${AB==='reemb'}" data-rsab="reemb">Reembolsos</button><button type="button" class="${AB==='res'?'on':''}" aria-pressed="${AB==='res'}" data-rsab="res">Guardado</button></div>`:''}
      ${AB==='res'?htmlReserva(y,m):`      <div class="rb-lista">${grupos.length?grupos.map(([q,xs])=>{const st=xs.reduce((a,x)=>a+x.valor,0);return `<div class="rb-grupo"><div class="rb-pessoa"><b>${q?esc(q):'Sem nome'}</b><span class="rb-pdir"><span>${brl(st)}</span>${q?`<button type="button" class="chip rb-pdf" data-rbpdf="${esc(q)}" title="Gerar um PDF com o que ${esc(q)} tem a te devolver">${ICO_PDF} PDF</button>`:''}</span></div>
        ${q?'':'<div class="note rb-semnome">Para incluir estes no PDF de alguém, abra o lançamento pelo lápis e preencha "De quem?".</div>'}
        <ul class="sj-lista">${xs.map(x=>`<li><div><b>${esc(x.desc)}</b><div class="note">${x.data?fmtData(x.data):'sem data'} · ${esc(x.origem)}</div></div><div class="rb-dir"><span class="sj-v">${brl(x.valor)}</span><button class="paid ${x.recebido?'yes':'no'}" data-rb="${esc(x.fonte)}|${esc(x.id)}">${x.recebido?'Recebido':'A receber'}</button></div>${x.fonte==='cc'&&x.recebido&&(cartaoSepara(x.ref.cartao)||x.ref.guard)&&!x.ref.sep?`<button type="button" class="rb-onde" data-rbonde="${esc(x.id)}">${x.ref.guard?ICO_COFRE+' Guardado para a fatura':'Na conta'} · <u>mudar</u></button>`:''}</li>`).join('')}</ul></div>`;}).join(''):'<div class="note" style="padding:12px 0">Nenhum reembolso neste mês.</div>'}</div>
      <div class="rb-tot"><div><span>Total</span><b>${brl(tot)}</b></div><div class="pos"><span>Já recebido</span><b>${brl(rec)}</b></div><div class="${tot-rec>0.004?'rb-falta':''}"><span>A receber</span><b>${brl(tot-rec)}</b></div></div>
      <div class="note">Toque em "A receber" quando a pessoa te pagar. O botão "PDF" gera um resumo do que cada pessoa tem a te devolver neste mês, para você enviar.</div>`}
      <div class="modal-bt um"><button class="btn" data-r="0">Fechar</button></div></div>`;
  };
  const fim=()=>{document.removeEventListener('keydown',tecla,true);w.remove();ant&&ant.focus&&ant.isConnected&&ant.focus();};
  const tecla=e=>{if(e.key==='Escape'&&!document.querySelector('.pg-onde')){e.preventDefault();fim();}};
  w.addEventListener('click',async e=>{
    const tb=e.target.closest('[data-rsab]'); if(tb){AB=tb.dataset.rsab;montar();w.querySelector(`[data-rsab="${AB}"]`).focus();return;}
    const rs=e.target.closest('[data-rs]'); if(rs){const [o,yy,mm,id]=rs.dataset.rs.split('|'),x=yr(+yy).cc[+mm].compras.find(z=>z.id===id);if(!x)return;
      if(o==='g')x.guard=true;else if(o==='s')x.sep=true;else{const v=await perguntaOnde(x);if(!v)return;x.recebido=true;if(v==='g')x.guard=true;else delete x.guard;}
      touch(ccKey(+yy,+mm));const el=w.querySelector('.rs-lista'),t=el?el.scrollTop:0;render();montar();const n=w.querySelector('.rs-lista');if(n)n.scrollTop=t;return;}
    const on=e.target.closest('[data-rbonde]'); if(on){const x=yr(y).cc[m].compras.find(z=>z.id===on.dataset.rbonde),v=x&&await perguntaOnde(x);if(v){if(v==='g')x.guard=true;else delete x.guard;touch(ccKey(y,m));render();montar();}return;}
    const pb=e.target.closest('[data-rbpdf]'); if(pb){pdfReembolso(y,m,pb.dataset.rbpdf);return;}
    const b=e.target.closest('[data-rb]'); if(b){const [fonte,id]=b.dataset.rb.split('|');
      if(fonte==='cc'){const x=yr(y).cc[m].compras.find(z=>z.id===id);if(x){if(!x.recebido&&cartaoSepara(x.cartao)&&!x.sep){const v=await perguntaOnde(x);if(!v)return;if(v==='g')x.guard=true;else delete x.guard;}else delete x.guard;x.recebido=!x.recebido;touch(ccKey(y,m));}}
      else{const x=yr(y).months[m].find(z=>z.id===id);if(x){x.pago=!x.pago;touch(monthKey(y,m));}}
      render();montar();const nb=w.querySelector(`[data-rb="${b.dataset.rb}"]`);nb&&nb.focus();return;}
    if(e.target.closest('[data-r]')||e.target===w)fim();});
  document.addEventListener('keydown',tecla,true);
  montar(); document.body.appendChild(w); w.querySelector('.sj-x').focus();
}
/* janela "Adicionar lançamento" */
function janelaNovo(){
  const ant=document.activeElement, w=document.createElement('div'); w.className='modal-fundo';
  const y=ano, m=cur;
  w.innerHTML=`<form class="modal modal-lista modal-edit" role="dialog" aria-modal="true" aria-labelledby="nvT" novalidate>
    <div class="sj-top"><div><h2 id="nvT">Adicionar lançamento</h2><div class="note">${MESL[m]} de ${y}</div></div><button type="button" class="sj-x" data-r="0" aria-label="Fechar">×</button></div>
    <div class="ed-grid">
      <label class="ed-full">Descrição<input class="field" id="nDesc" placeholder="Ex.: Mercado" required></label>
      <label>Valor (R$)<input class="field" id="nVal" inputmode="decimal" autocomplete="off" placeholder="0,00" required></label>
      <label>Data<input class="field" type="date" id="nData" value="${isoDe(y,m,diaPadrao())}" min="${limMes().min}" max="${limMes().max}"></label>
      <div class="ed-lab">Tipo${tipoPick('nTipo','')}</div>
      <div class="ed-lab">Categoria${catPick('nCat','','')}</div>
      ${campoMeta('n','','')}

      <label class="ed-full ed-chk"><input type="checkbox" id="nPago" checked> <span id="nPagoT">Já pago</span></label>
      <label class="ed-full ed-chk"><input type="checkbox" id="nFixo"> <span>Fixo (repete todo mês) <span class="note">· entra no "Copiar fixos"</span></span></label>
      <label class="ed-full ed-chk" id="nReqBox" hidden><input type="checkbox" id="nReq"> <span>Este lançamento requer reembolso?</span></label>
      <div class="ed-full ed-grid nreq" id="nReqCampos" hidden>
        <label>Quem vai te pagar?<input class="field" id="nRQuem" maxlength="40" placeholder="Ex.: Vitória"></label>
        <label>Valor do reembolso (R$)<input class="field" id="nRVal" inputmode="decimal" autocomplete="off" placeholder="o valor todo"></label>
        <div class="ed-full note">O app cria o reembolso a receber junto, com o nome da pessoa na frente (ex.: "Vitória – Financiamento").</div>
      </div>
    </div>
    <div class="modal-bt"><button type="button" class="btn cancela" data-r="0">Cancelar</button><button type="submit" class="btn">Adicionar</button></div>
    <label class="note ed-mais"><input type="checkbox" id="nMais"> Continuar adicionando depois de salvar</label></form>`;
  const q=i=>w.querySelector('#'+i);
  const fim=()=>{document.removeEventListener('keydown',tecla);w.remove();ant&&ant.focus&&ant.isConnected&&ant.focus();};
  const tecla=e=>{if(e.key==='Escape'&&!e.defaultPrevented){e.preventDefault();fim();}};
  q('nReq').addEventListener('change',()=>{q('nReqCampos').hidden=!q('nReq').checked;if(q('nReq').checked)q('nRQuem').focus();});
  q('nRVal').addEventListener('input',e=>{const el=e.target;el.value=el.value.replace(/[^\d.,]/g,'');});
  q('nTipo').addEventListener('change',()=>{const t=q('nTipo').value;q('nMetaBox').hidden=t!=='Investimento'||!metasAtivas().length;setCatPick('nCat',t,q('nCat').value,true);q('nReqBox').hidden=t!=='Despesa';if(t!=='Despesa'){q('nReq').checked=false;q('nReqCampos').hidden=true;}q('nPagoT').textContent=recebe(t)?'Já recebido':'Já pago';});
  w.addEventListener('click',e=>{if(e.target.closest('[data-r]')||e.target===w)fim();});
  w.querySelector('form').addEventListener('submit',e=>{e.preventDefault();
    const d=q('nDesc').value.trim(), v=parseBR(q('nVal').value), dt=q('nData').value;
    if(!d){avisoCampo(q('nDesc'),MSG_FALTA.aDesc);return;}
    if(!(v>0)){avisoCampo(q('nVal'),'Digite um valor maior que zero, só com números (ex.: 18,50).');return;}
    if(faltaCat('nTipo','Escolha o tipo.')) return;
    if(faltaCat('nCat')) return;
    const req=q('nTipo').value==='Despesa'&&q('nReq').checked, rq=q('nRQuem').value.trim(), rv=q('nRVal').value.trim()?parseBR(q('nRVal').value):v;
    if(req&&!rq){avisoCampo(q('nRQuem'),'Escreva o nome de quem vai te pagar.');return;}
    if(req&&!(rv>0)){avisoCampo(q('nRVal'),'Digite um valor maior que zero (ex.: 456,52).');return;}
    if(req&&rv>v+0.004){avisoCampo(q('nRVal'),'O reembolso não pode ser maior que o valor do lançamento.');return;}
    let mt=null, antes=0;
    {const it0={id:uid(),data:dt&&dt.slice(0,7)===`${y}-${pad(m)}`?dt:isoDe(y,m,diaPadrao()),desc:d,tipo:q('nTipo').value,cat:q('nCat').value,valor:v,pago:q('nPago').checked,fixo:q('nFixo').checked};if(it0.tipo==='Investimento'&&q('nMeta').value){mt=metaDe(q('nMeta').value);antes=calcMeta(mt).guard;it0.meta=mt.id;}yr(y).months[m].push(it0);
      if(req){const rb={id:uid(),data:it0.data,desc:`${rq} – ${d}`,tipo:'Reembolso',cat:cats('Reembolso')[0]||'Reembolso',valor:Math.round(rv*100)/100,pago:false,fixo:it0.fixo,quem:rq,vinc:it0.id};it0.reemb=rb.id;yr(y).months[m].push(rb);}}
    yr(y).keep=true; touch(monthKey(y,m)); render();
    if(q('nMais').checked){q('nDesc').value='';q('nVal').value='';q('nFixo').checked=false;q('nReq').checked=false;q('nReqCampos').hidden=true;q('nRQuem').value='';q('nRVal').value='';q('nDesc').focus();showBanner(`"${d}" adicionado. Pode lançar o próximo.`);return;}
    fim(); showBanner(`"${d}" adicionado em ${MESL[m]}${mt?` e na meta "${mt.nome}"`:''}.`); if(mt)metaBatida(mt,antes);});
  document.addEventListener('keydown',tecla);
  document.body.appendChild(w); q('nDesc').focus();
}
function janelaNovaCompra(cardId){
  if(!CARTOES.length) return;
  const ant=document.activeElement, w=document.createElement('div'); w.className='modal-fundo';
  let sel=cardId||CCSEL||CARTOES[0].id;
  w.innerHTML=`<form class="modal modal-lista modal-edit" role="dialog" aria-modal="true" aria-labelledby="ncT" novalidate>
    <div class="sj-top"><div><h2 id="ncT">Adicionar compra no cartão</h2><div class="note">A fatura certa é escolhida pela data</div></div><button type="button" class="sj-x" data-r="0" aria-label="Fechar">×</button></div>
    <div class="ed-grid">
      <div class="ed-full ed-lab">Cartão<div class="ccpick" role="radiogroup" aria-label="Cartão">${CARTOES.map(k=>{const [,,c1,c2]=corCartao(k);return `<label class="ccopt" style="--c1:${c1};--c2:${c2}"><input type="radio" name="ncCartao" value="${esc(k.id)}" ${k.id===sel?'checked':''}><span><i aria-hidden="true"></i>${esc(k.nome)}</span></label>`;}).join('')}</div></div>
      <label class="ed-full">Descrição<input class="field" id="ncDesc" placeholder="Ex.: Mercado, Posto, Farmácia" required></label>
      <label>Valor total (R$)<input class="field" id="ncVal" inputmode="decimal" autocomplete="off" placeholder="0,00" required></label>
      <label>Data da compra<input class="field" type="date" id="ncData" value="${hojeISO()}" required></label>
      <div class="ed-lab">Categoria${catPick('ncCat','Despesa','')}</div>
      <label>Parcelas${selApp(`<select class="field" id="ncParc">${Array.from({length:24},(_,i)=>`<option value="${i+1}">${i===0?'À vista':(i+1)+'x'}</option>`).join('')}</select>`)}</label>
      <label class="ed-full ed-chk"><input type="checkbox" id="ncReq"> <span>Esta compra requer reembolso?</span></label>
      <div class="ed-full ed-grid nreq" id="ncReqCampos" hidden>
        <label>Quem vai te pagar?<input class="field" id="ncQuem" maxlength="40" placeholder="Ex.: Vitória"></label>
        <label>Valor do reembolso parcial<input class="field" id="ncRVal" inputmode="decimal" autocomplete="off" placeholder="vazio = compra toda"></label>
        <div class="ed-full dica-reemb" role="note"><span aria-hidden="true">ⓘ</span><span>Só preencha o valor se o reembolso for <b>parcial</b>, ou seja, se a pessoa vai pagar só uma parte da compra (ex.: metade). Se ela vai pagar a compra toda, deixe em branco.</span></div>
        <div class="ed-full note" id="ncRInfo"></div>
      </div>
      <label class="ed-full ed-chk" id="ncAssinBox"><input type="checkbox" id="ncAssin"> <span>Assinatura (repete todo mês) <span class="note">· Netflix, Google One, Spotify…</span></span></label>
      <label class="sepbox ed-full" for="ncSep" id="ncSepBox" hidden><input type="checkbox" id="ncSep"><span><b>Já separei o dinheiro desta compra</b><span class="note">A compra conta no mês em que foi feita e não pesa no mês da fatura.</span></span></label>
      <div class="note ed-full" id="ncPrev"></div>
    </div>
    <div class="modal-bt"><button type="button" class="btn cancela" data-r="0">Cancelar</button><button type="submit" class="btn">Adicionar compra</button></div>
    <label class="note ed-mais"><input type="checkbox" id="ncMais"> Continuar adicionando depois de salvar</label></form>`;
  const q=i=>w.querySelector('#'+i);
  const cartaoSel=()=>CARTOES.find(k=>k.id===(corEscolhida(w,'ncCartao')||sel));
  q('ncReq').addEventListener('change',()=>{q('ncReqCampos').hidden=!q('ncReq').checked;if(q('ncReq').checked)q('ncQuem').focus();});
  q('ncRVal').addEventListener('input',e=>{e.target.value=e.target.value.replace(/[^\d.,]/g,'');});
  const infoN=()=>{const quem=q('ncQuem').value.trim()||'A pessoa', rv=q('ncRVal').value.trim()?parseBR(q('ncRVal').value):0, tt=parseBR(q('ncVal').value);
    q('ncRInfo').innerHTML=infoReemb(quem,rv,tt,+q('ncParc').value||1);};
  ['ncRVal','ncQuem','ncVal'].forEach(i=>q(i).addEventListener('input',infoN)); q('ncParc').addEventListener('change',infoN); infoN();
  const prev=()=>{const card=cartaoSel(), data=q('ncData').value, v=parseBR(q('ncVal').value), n=+q('ncParc').value||1, quem=q('ncReq').checked?q('ncQuem').value.trim():'', rvp=q('ncRVal').value.trim()?parseBR(q('ncRVal').value):0;
    const ok=!!(card&&card.separa&&n===1); q('ncSepBox').hidden=!ok; if(!ok) q('ncSep').checked=false;
    q('ncAssinBox').hidden=n>1; if(n>1) q('ncAssin').checked=false;
    if(!card||!/^\d{4}-\d\d-\d\d$/.test(data)){q('ncPrev').textContent='';return;}
    const f=faturaDe(card,data);
    q('ncPrev').textContent=`Entra na fatura de ${MESL[f.m]}/${f.y} do ${card.nome} (vence ${String(card.vence).padStart(2,'0')}/${pad(f.m)})`+(v&&n>1?` · ${n}x de ${brl(parcelas(v,n)[0])}, até ${MES[norm(f.y,f.m+n-1).m]}/${norm(f.y,f.m+n-1).y}`:'')+(quem?` · ${rvp>0&&v&&rvp<v-0.004?`${quem} te devolve ${brl(rvp)}`:`vira reembolso a receber de ${quem}`}`:'')+(q('ncAssin').checked?' · assinatura: entra nas próximas faturas pelo "Copiar fixos"':'')+(q('ncSep').checked?` · conta como despesa de ${MESL[+data.slice(5,7)-1]} (dinheiro já separado)`:'');};
  const fim=()=>{document.removeEventListener('keydown',tecla);w.remove();ant&&ant.focus&&ant.isConnected&&ant.focus();};
  const tecla=e=>{if(e.key==='Escape'&&!e.defaultPrevented){e.preventDefault();fim();}};
  w.addEventListener('input',prev); w.addEventListener('change',prev);
  w.addEventListener('focusout',e=>{if(e.target.id==='ncVal'&&e.target.value){const n=parseBR(e.target.value);e.target.value=n?fmtMoeda(n):'';}});
  w.addEventListener('click',e=>{if(e.target.closest('[data-r]')||e.target===w)fim();});
  w.querySelector('form').addEventListener('submit',e=>{e.preventDefault();
    const card=cartaoSel(), desc=q('ncDesc').value.trim(), valor=parseBR(q('ncVal').value), data=q('ncData').value, req=q('ncReq').checked, quem=req?q('ncQuem').value.trim():'', rvT=req&&q('ncRVal').value.trim()?parseBR(q('ncRVal').value):0;
    if(!desc){avisoCampo(q('ncDesc'),MSG_FALTA.cfDesc);return;}
    if(!(valor>0)){avisoCampo(q('ncVal'),'Digite um valor maior que zero, só com números (ex.: 297,00).');return;}
    if(faltaCat('ncCat')) return;
    if(!data){avisoCampo(q('ncData'),'Escolha a data da compra.');return;}
    if(req&&!quem){avisoCampo(q('ncQuem'),'Escreva o nome de quem vai te pagar.');return;}
    if(req&&q('ncRVal').value.trim()&&!(rvT>0)){avisoCampo(q('ncRVal'),'Digite um valor maior que zero (ex.: 150,00).');return;}
    if(rvT>valor+0.004){avisoCampo(q('ncRVal'),'O reembolso não pode ser maior que o valor da compra.');return;}
    const f=addCompra({cartao:card.id,data,desc,cat:q('ncCat').value,valor,n:+q('ncParc').value||1,terceiro:!!quem,quem,sep:q('ncSep').checked,assin:q('ncAssin').checked,rvTotal:rvT});
    render();
    const onde=f?` na fatura de ${MESL[f.m]}/${f.y} do ${card.nome}`:'';
    if(q('ncMais').checked){q('ncDesc').value='';q('ncVal').value='';q('ncQuem').value='';q('ncRVal').value='';q('ncReq').checked=false;q('ncReqCampos').hidden=true;q('ncAssin').checked=false;q('ncParc').value='1';prev();q('ncDesc').focus();showBanner(`"${desc}" lançada${onde}. Pode lançar a próxima.`);return;}
    fim(); showBanner(`"${desc}" lançada${onde}.`);});
  document.addEventListener('keydown',tecla);
  document.body.appendChild(w); prev(); q('ncDesc').focus();
}
/* ============================================================
   Lançar por voz: fala → texto (reconhecimento do navegador) → regras → conferir → lançar
   Tudo acontece no aparelho; nenhuma IA externa. Pensado para depois trocar o
   "entender" por uma IA, se for preciso (função entenderFala).
   ============================================================ */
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
  if(tipo==='Despesa'&&/ipva|licenciamento|multa|imposto|iptu|dpvat|detran/.test(t)){const mi=lista.find(c=>/multa|imposto|taxa/i.test(c)); if(mi) return mi;}
  for(const [c0,re] of tabela){const c=catAtual(tipo,c0); if(re.test(t)&&lista.includes(c)) return c;}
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
    <div class="modal-bt"><button type="button" class="btn cancela" data-r="0">Cancelar</button><button type="button" class="btn" id="vzOk">Continuar</button></div></div>`;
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
        <label>Onde${selApp(`<select class="field" data-k="onde">${ondeOpts(x.onde,x.tipo)}</select>`)}</label>
        <label class="vz-parc" ${x.onde?'':'hidden'}>Parcelas${selApp(`<select class="field" data-k="parc">${Array.from({length:24},(_,n)=>`<option value="${n+1}" ${n+1===x.parc?'selected':''}>${n===0?'À vista':(n+1)+'x'}</option>`).join('')}</select>`)}</label>
        <label class="ed-chk vz-pago" ${x.onde?'hidden':''}><input type="checkbox" data-k="pago" ${x.pago?'checked':''}> <span>${ENTRADA.has(x.tipo)?'Já recebido':'Já pago'}</span></label>
      </div>
      ${x.orig?`<div class="note vz-orig">Você disse: "${esc(x.orig)}"</div>`:''}</div>`;};
  w.innerHTML=`<form class="modal modal-lista modal-edit modal-conf" role="dialog" aria-modal="true" aria-labelledby="vcT" novalidate>
    <div class="sj-top"><div><h2 id="vcT"></h2><div class="note">Confira antes de lançar. Toque em qualquer campo para corrigir.</div></div><button type="button" class="sj-x" data-r="0" aria-label="Fechar">×</button></div>
    <div class="vz-lista">${itens.map(card).join('')}</div>
    <button type="button" class="btn ghost vz-add" data-vadd="1">+ Adicionar item</button>
    <div class="vz-tot"><span>Saldo dos itens</span><b id="vcTot"></b></div>
    <div class="modal-bt"><button type="button" class="btn cancela" data-r="0">Cancelar</button><button type="submit" class="btn" id="vcOk"></button></div></form>`;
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
    if(e.target.id==='vT'+i){const t=e.target.value;setCatPick('vC'+i,t,w.querySelector('#vC'+i).value);const o=it.querySelector('[data-k="onde"]');const v=t==='Despesa'?o.value:'';o.innerHTML=ondeOpts(v,t);it.querySelector('.vz-pago span').textContent=recebe(t)?'Já recebido':'Já pago';}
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
function confirmar({titulo,texto,ok='Excluir',unico=false}){
  return new Promise(res=>{
    const ant=document.activeElement, w=document.createElement('div'); w.className='modal-fundo';
    w.innerHTML=`<div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="mdT" aria-describedby="mdX">
      <div class="modal-ico">${ICO_LIXO}</div><h2 id="mdT">${esc(titulo)}</h2><p id="mdX">${texto}</p>
      <div class="modal-bt${unico?' um':''}">${unico?`<button class="btn" data-r="0">${esc(ok)}</button>`:`<button class="btn cancela" data-r="0">Cancelar</button><button class="btn perigo" data-r="1">${esc(ok)}</button>`}</div></div>`;
    const fim=v=>{document.removeEventListener('keydown',tecla,true);w.remove();ant&&ant.focus&&ant.focus();res(v);};
    const tecla=e=>{if(e.key==='Escape'){e.preventDefault();fim(false);}};
    w.addEventListener('click',e=>{const b=e.target.closest('[data-r]');if(b)fim(b.dataset.r==='1');else if(e.target===w)fim(false);});
    document.addEventListener('keydown',tecla,true);
    document.body.appendChild(w); w.querySelector('[data-r="0"]').focus();
  });
}
function limMes(){return {min:isoDe(ano,cur,1),max:isoDe(ano,cur,diasNoMes(ano,cur))};}
const ICO_CAL='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>';
/* data da linha: mostra "25/11" e abre o calendário do aparelho ao tocar */
function campoData(x){const l=limMes(),d=diaDe(x)?x.data:'';
  return `<label class="dt" title="Mudar a data">${d?`${d.slice(8,10)}/${d.slice(5,7)}`:'Sem data'}${ICO_CAL}<input type="date" data-f="data" value="${d}" min="${l.min}" max="${l.max}" aria-label="Data"></label>`;}
function fmtData(iso){return /^\d{4}-\d\d-\d\d$/.test(iso||'')?`${iso.slice(8,10)}/${iso.slice(5,7)}/${iso.slice(0,4)}`:'';}
/* ---------- filtro em caminho: Filtrar → escolher o tipo de filtro → escolher a opção ---------- */
let FP=null, FSTEP=null;   // painel aberto ('mes'|'cc') e passo (null = "Filtrar por"; senão a chave do grupo)
const ICO_FUNIL='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8.5V19l-4 2v-7.5z"/></svg>';
const ICO_SETA='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
const ICO_VOLTA='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>';
const ICO_OK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
function contar(lista,fn){const m=new Map();lista.forEach(x=>{[].concat(fn(x)).forEach(k=>m.set(k,(m.get(k)||0)+1));});return m;}
function barraCaminho(id,grupos,o,nVis,nTot,palavra){
  const ativos=grupos.filter(g=>o[g.k]);
  const rot1=(g,v)=>{const op=g.opts.find(([x])=>x===v);return op?op[1]:v==='entradas'?'Entradas':v==='rendas'?'Renda + vale':v;};
  const rot=g=>{const vs=fv(o[g.k]).map(v=>rot1(g,v));return vs.length>2?`${vs[0]}, ${vs[1]} +${vs.length-2}`:vs.join(', ');};
  let painel='';
  if(FP===id){
    const g=grupos.find(x=>x.k===FSTEP);
    painel=!g?`<div class="fmenu" role="menu" aria-label="Filtrar por">
        <div class="fmhead"><b>Filtrar por</b></div>
        ${grupos.map(x=>`<button type="button" class="fmrow" role="menuitem" data-fstep="${x.k}"><span>${x.t}</span><span class="fmval">${o[x.k]?esc(rot(x)):x.todos}</span>${ICO_SETA}</button>`).join('')}
      </div>`
      :`<div class="fmenu" role="menu" aria-label="${g.t}">
        <div class="fmhead"><button type="button" class="fmback" data-fstep="" aria-label="Voltar">${ICO_VOLTA}</button><b>${g.t}</b></div>
        <div class="fmlist">
        ${g.multi?`<div class="fmdica note">Marque um ou mais</div>`:''}
        <button type="button" class="fmrow fmopt ${!o[g.k]?'on':''}" role="${g.multi?'menuitemcheckbox':'menuitemradio'}" aria-checked="${!o[g.k]}" ${g.multi?`data-ftog="${id}" data-k="${g.k}" data-v=""`:`data-fset="${id}" data-k="${g.k}" data-v=""`}><span>${g.todos}</span><span class="fmval">${nTot}</span><span class="fmck">${!o[g.k]?ICO_OK:''}</span></button>
        ${g.opts.map(([v,l,n])=>{const on=g.multi?fv(o[g.k]).includes(v):o[g.k]===v;
          return g.multi?`<button type="button" class="fmrow fmopt fmmulti ${on?'on':''}" role="menuitemcheckbox" aria-checked="${on}" data-ftog="${id}" data-k="${g.k}" data-v="${esc(v)}"><span class="fmlab"><span class="fmbox" aria-hidden="true">${on?ICO_OK:''}</span>${esc(l)}</span><span class="fmval">${n||0}</span><span></span></button>`
          :`<button type="button" class="fmrow fmopt ${on?'on':''}" role="menuitemradio" aria-checked="${on}" data-fset="${id}" data-k="${g.k}" data-v="${esc(v)}"><span>${esc(l)}</span><span class="fmval">${n||0}</span><span class="fmck">${on?ICO_OK:''}</span></button>`;}).join('')}
        </div>${g.multi?`<div class="fmfoot"><button type="button" class="btn" data-fdone="1">Pronto</button></div>`:''}</div>`;
  }
  return `<div class="fbar">
    <div class="fwrap"><button type="button" class="fbtn ${ativos.length?'on':''}" data-fp="${id}" aria-expanded="${FP===id}">${ICO_FUNIL}<span>Filtrar</span></button>${painel}</div>
    ${ativos.map(g=>`<button type="button" class="fchip" data-fx="${id}" data-k="${g.k}" title="Tirar este filtro"><span>${g.t}: <b>${esc(rot(g))}</b></span><span class="fx" aria-hidden="true">✕</span></button>`).join('')}
    ${ativos.length?`<span class="note fres">${nVis} de ${nTot} ${palavra}</span>`:''}
  </div>`;
}
function barraFiltrosMes(todos,nVis){
  const cT=contar(todos,x=>[x.tipo].concat(ENTRADA.has(x.tipo)||x.tipo==='Vale (benefício)'?['entradas']:[])), cC=contar(todos,x=>x.cat), cS=contar(todos,x=>x.pago?'pago':'pend');
  const cV=new Map(FAIXAS.slice(1).map(([f])=>[f,todos.filter(x=>naFaixa(x.valor,f)).length]));
  /* categorias das compras do cartão que entram na fatura do mês também aparecem (elas abrem dentro da fatura) */
  const ccM=S.cc[cur].compras.filter(x=>x.cat); ccM.forEach(x=>cC.set(x.cat,(cC.get(x.cat)||0)+1));
  const cats=[...new Set(todos.map(x=>x.cat).filter(Boolean).concat(ccM.map(x=>x.cat),fv(F.cat)))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
  return barraCaminho('mes',[
    {k:'tipo',t:'Tipo',todos:'Todos os tipos',multi:true,opts:TIPOS.map(t=>[t,t,cT.get(t)])},
    {k:'cat',t:'Categoria',todos:'Todas as categorias',multi:true,opts:cats.map(c=>[c,c,cC.get(c)])},
    {k:'valor',t:'Valor',todos:'Qualquer valor',opts:FAIXAS.slice(1).map(([f,l])=>[f,l,cV.get(f)])},
    {k:'sit',t:'Situação',todos:'Todas as situações',opts:[['pago','Pago / recebido',cS.get('pago')],['pend','A pagar / receber',cS.get('pend')]]}],F,nVis,todos.length,'lançamentos');
}
function barraFiltrosCC(compras,inline){
  FC.cartao='';
  const cK=contar(compras,x=>x.cartao), cC=contar(compras,x=>x.cat);
  const cV=new Map(FAIXAS.slice(1).map(([f])=>[f,compras.filter(x=>naFaixa(x.valor,f)).length]));
  const cS=new Map(['avista','parcelada','terceiro','separada'].map(k=>[k,compras.filter(x=>compraSitOk(k,x)).length]));
  const cats=[...new Set(compras.map(x=>x.cat).filter(Boolean).concat(fv(FC.cat)))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
  const grupos=[];
  grupos.push({k:'cat',t:'Categoria',todos:'Todas as categorias',multi:true,opts:cats.map(c=>[c,c,cC.get(c)])},
    {k:'valor',t:'Valor',todos:'Qualquer valor',opts:FAIXAS.slice(1).map(([f,l])=>[f,l,cV.get(f)])},
    {k:'sit',t:'Situação',todos:'Todas as compras',opts:[['avista','À vista',cS.get('avista')],['parcelada','Parceladas',cS.get('parcelada')],['terceiro','De outra pessoa',cS.get('terceiro')]].concat(CARTOES.some(k=>k.separa)?[['separada','Com dinheiro separado',cS.get('separada')]]:[])});
  const nVis=compras.filter(x=>catOk(FC.cat,x.cat)&&naFaixa(x.valor,FC.valor)&&compraSitOk(FC.sit,x)).length;
  const h=barraCaminho('cc',grupos,FC,nVis,compras.length,'compras');
  return inline?`<div class="ccfiltro">${h}</div>`:`<section class="card fcard">${h}</section>`;
}

function prevMonth(){return cur>0?S.months[cur-1]:(Y[ano-1]?Y[ano-1].months[11]:[]);}
function prevCC(){return cur>0?S.cc[cur-1]:(Y[ano-1]?Y[ano-1].cc[11]:{compras:[]});}
/* "fixo": o que você marcou; lançamentos antigos (sem marcação) seguem a regra de antes */
function regraFixo(x){
  if(x.tipo==='Investimento') return true;
  if(['Renda','Reembolso'].includes(x.tipo)) return ['Salário','Aluguel recebido','Reembolso'].includes(x.cat)&&!/nubank|cart[ãa]o|exame|corrida|congresso|whey|pel[íi]cula|col[íi]rio/i.test(x.desc);
  if(x.tipo!=='Despesa') return false;
  return ['Moradia','Financiamento','Dívidas e parcelas','Cuidados pessoais','Oferta e doações'].includes(x.cat)||(x.cat==='Carro'&&/seguro|gasolina/i.test(x.desc))||/\d+\/\d+/.test(x.desc);
}
function ehFixo(x){return x&&('fixo' in x)?!!x.fixo:regraFixo(x||{});}
function assinPrev(){return ((prevCC()||{}).compras||[]).filter(x=>x.assin&&x.total===1);}
function maisUmMes(iso){if(!/^\d{4}-\d\d-\d\d$/.test(iso||''))return '';const y=+iso.slice(0,4),m=+iso.slice(5,7)-1,d=+iso.slice(8,10),t=norm(y,m+1);return isoDe(t.y,t.m,Math.min(d,diasNoMes(t.y,t.m)));}

function kpiSaldo(){
  const z=saldoMes(cur), hj=new Date(), agora=ano===hj.getFullYear()&&cur===hj.getMonth();
  const tit=agora?'Saldo agora':'Saldo de '+MES[cur];
  const dica=`Em dinheiro, contando só o que já está Recebido ou Pago neste mês. Entrou ${brl(z.entrou)}, saiu ${brl(z.saiu)}.`+(z.vaiEntrar||z.vaiSair?` Se tudo se confirmar, o mês fecha com ${brl(z.fim)}.`:'');
  return `<div class="kpi kpi-saldo" title="${dica}"><span class="l">${tit}</span><span class="v ${z.saldo<0?'neg':''}">${brl(z.saldo)}</span>
    <span class="s">${z.vaiSair?brl0(z.vaiSair)+' ainda a pagar':'tudo pago'}</span>
    <span class="s">${z.vaiEntrar?brl0(z.vaiEntrar)+' ainda a receber':'tudo recebido'}</span>
    ${z.vale?`<span class="s">+ ${brl0(z.vale)} em vale (à parte)</span>`:''}</div>`;
}
function viewMes(){
  if(!hasData()) return viewBoasVindas();
  const c=calc(cur);
  const todos=S.months[cur].map((x,i)=>({...x,_i:i}));
  const items=todos.filter(x=>tipoOk(F.tipo,x.tipo)&&catOk(F.cat,x.cat)&&naFaixa(x.valor,F.valor)&&sitOk(F.sit,!!x.pago))
    .sort(ordMes);
  const fAtivo=filtrosAtivos(F);
  /* gráfico = gasto real: a sua parte de cada despesa, já sem o que outra pessoa devolve */
  const GR=gastoRealItens(ano,cur), ct={}; GR.itens.forEach(x=>{if(x.sua>0.004){const k=x.cat||'Sem categoria';ct[k]=Math.round(((ct[k]||0)+x.sua)*100)/100;}});
  const grSoltos=GR.soltos.reduce((a,x)=>a+x.valor,0);
  const cl=Object.entries(ct).sort((a,b)=>b[1]-a[1]); const mx=cl.length?cl[0][1]:1;
  const prevHas=prevMonth().length+assinPrev().length, prevLbl=cur>0?MESL[cur-1]:'Dezembro de '+(ano-1);
  const rows=items.map(x=>{const dd=diaDe(x)?x.data:'';return `<tr data-i="${x._i}">
      <td class="c-data">${dd?`${dd.slice(8,10)}/${dd.slice(5,7)}`:'<span class="note">Sem data</span>'}</td>
      <td class="c-desc"><span class="tx-desc">${esc(x.desc)}</span>${metaTag(x)}${x.obs?`<div class="note">${esc(x.obs)}</div>`:''}</td>
      <td class="c-cat"><span class="c-tipo">${esc(x.tipo)}</span><span class="c-cn">${esc(x.cat)}</span></td>
      <td class="num c-val">${brl(x.valor).replace('R$ ','')}</td>
      <td><button class="paid ${x.pago?'yes':'no'}" data-act="pago">${x.pago?(recebe(x.tipo)?'Recebido':'Pago'):(recebe(x.tipo)?'A receber':'A pagar')}</button></td>
      <td><div class="acoes"><button class="del edt" data-act="edit" title="Editar lançamento" aria-label="Editar lançamento ${esc(x.desc)}">${ICO_LAPIS}</button><button class="del" data-act="del" title="Excluir lançamento" aria-label="Excluir lançamento ${esc(x.desc)}">${ICO_LIXO}</button></div></td></tr>`;}).join('');
  return `<div style="display:flex;flex-direction:column;gap:16px">
  <div class="kpis">
    <div class="kpi"><span class="l kpi-top">Renda<button type="button" class="kpi-ver" data-act="verRenda" title="Ver a renda do mês item por item">${ICO_VER}<span>Ver</span></button></span><span class="v">${brl(c.renda+c.vale)}</span>${c.vale?`<span class="s">${brl0(c.renda)} em dinheiro</span><span class="s">${brl0(c.vale)} em vale</span>`:''}<span class="s">+ ${brl0(c.reemb)} de reembolsos</span></div>
    <div class="kpi"><span class="l kpi-top">Gasto real<button type="button" class="kpi-ver" data-act="verGasto" title="Ver o gasto real item por item: cada despesa com a sua parte, já sem o que te devolvem">${ICO_VER}<span>Ver</span></button></span><span class="v">${brl(c.greal)}</span><span class="s">despesas menos reembolsos</span></div>
    <div class="kpi"><span class="l">Investido</span><span class="v">${brl(c.inv)}</span><span class="s">${pct(c.taxa)} da renda${c.vale?' em dinheiro':''}</span></div>
    <div class="kpi hl"><span class="l">Sobra do mês</span><span class="v ${c.sobra<0?'neg':'pos'}">${brl(c.sobra)}</span><span class="s">entradas − despesas − investimentos</span></div>
    ${kpiSaldo()}
  </div>
  <div class="grid2">
    <section class="card">
      <div class="row"><h2>Lançamentos de ${MESL[cur]}</h2>${itensReembolso(ano,cur).length||reservas(ano,cur).some(f=>f.sep+f.dev>0.004)?`<button class="lnk-reemb" type="button" ${itensReembolso(ano,cur).length?'data-reemb="1"':'data-sepver="1"'} title="Ver reembolsos do mês e o dinheiro guardado para as faturas">${ICO_REEMB}<span>${itensReembolso(ano,cur).length?'Reembolsos':'Guardado'}</span></button>`:''}</div>
      <div class="addrow"><button class="btn addlanc" type="button" data-act="novoLanc"><span aria-hidden="true">+</span> Adicionar lançamento</button><button class="btn ghost addvoz" type="button" data-act="voz" title="Lançar falando">${ICO_MIC}<span>Falar</span></button></div>
      ${todos.length?`<div class="fbar-ord">${barraFiltrosMes(todos,items.length)}<div class="ord-mob" role="group" aria-label="Ordenar lançamentos"><span class="note">Ordenar:</span>${[['data','Data'],['sit','Situação'],['valor','Valor']].map(([c,l])=>{const on=ORDM.c===c;return `<button type="button" class="ord-bt ${on?'on':''}" data-ord="${c}" aria-pressed="${on}">${l}${on?`<span aria-hidden="true"> ${ORDM.d>0?'▲':'▼'}</span>`:''}</button>`;}).join('')}</div></div>`:''}
      <div class="tbl" id="lanc"><table><thead><tr>${thOrd('data','Data')}${thOrd('desc','Descrição')}${thOrd('tipo','Tipo · Categoria')}${thOrd('valor','Valor','num')}${thOrd('sit','Situação')}<th></th></tr></thead>
      <tbody>${rows||(fAtivo&&todos.length?`<tr><td colspan="6" class="note" style="padding:16px 6px">${F.cat&&S.cc[cur].compras.some(x=>catOk(F.cat,x.cat))?`Nenhum lançamento direto em ${esc(fv(F.cat).join(', '))}. Veja abaixo as compras dos cartões.`:'Nenhum lançamento com esses filtros.'}</td></tr>`:S.cc[cur].compras.length?'':`<tr><td colspan="6" class="note" style="padding:16px 6px">Nenhum lançamento em ${MESL[cur]} ainda.${prevHas?' Use "Copiar fixos" ao lado para trazer as contas do mês anterior.':''}</td></tr>`)}</tbody></table></div>
      ${blocoFaturasMes()}
    </section>
    <aside style="display:flex;flex-direction:column;gap:16px">
      <section class="card"><div class="row"><div><h2>Para onde foi o seu dinheiro</h2><div class="note">Seu gasto real: a sua parte de cada despesa, já sem os reembolsos</div></div>${cl.length?`<div class="seg" role="group" aria-label="Tipo de gráfico"><button class="${grafTipo()==='rosca'?'on':''}" data-graf="rosca" aria-pressed="${grafTipo()==='rosca'}">Rosca</button><button class="${grafTipo()==='barras'?'on':''}" data-graf="barras" aria-pressed="${grafTipo()==='barras'}">Barras</button></div>`:''}</div>
        ${!cl.length?'<div class="note">Sem despesas lançadas.</div>':grafTipo()==='rosca'?rosca(cl):`<div class="bars">${cl.map(([k,v])=>`<div class="bar"><div class="t"><span>${esc(k)}</span><span>${brl(v)}</span></div><div class="track"><div class="fill" style="width:${Math.max(2,v/mx*100)}%"></div></div></div>`).join('')}</div>`}
        ${ct['Cartão de crédito']?'<div class="note">"Cartão de crédito" é uma fatura lançada inteira. Na aba Cartões, cada compra entra na sua categoria.</div>':''}
        ${grSoltos>0.004?`<div class="note">${brl(grSoltos)} de reembolsos sem despesa ligada não aparecem no gráfico. Para incluir, abra o reembolso pelo lápis e escolha "Reembolso de qual despesa?".</div>`:''}
      </section>
      <section class="card"><h2>Começar o mês</h2>
        <div class="note">Copia de ${prevLbl} os lançamentos marcados como <b>fixo</b> (como "a pagar" e "a receber") e as <b>assinaturas</b> dos cartões. Parcelas avançam sozinhas (11/12 → 12/12).</div>
        <button class="btn ghost" data-act="copiar" ${prevHas?'':'disabled'}>Copiar fixos de ${prevLbl}</button></section>

    </aside>
  </div></div>`;
}
/* ---------- gráfico de rosca: despesas por categoria ---------- */
function grafTipo(){return lsGet('grafCat','rosca')==='barras'?'barras':'rosca';}
function rosca(cl){
  const NCOR=14, tot=cl.reduce((a,[,v])=>a+v,0);   // cada categoria tem a sua fatia (as cores repetem só depois da 14ª)
  const fatias=cl.map(([k,v],i)=>({k,v,c:`var(--s${i%NCOR+1})`}));
  const R=92,r=60,C=100, pt=(rad,a)=>[C+rad*Math.sin(a),C-rad*Math.cos(a)];
  let a0=-Math.PI/2;   // começa às 9 horas: as maiores fatias ficam em cima e as menores embaixo
  const paths=fatias.map((f,i)=>{
    const fr=tot?f.v/tot:0, a1=a0+fr*2*Math.PI; let d;
    if(fr>=0.9999){d=`M${C} ${C-R}A${R} ${R} 0 1 1 ${C-0.01} ${C-R}ZM${C} ${C-r}A${r} ${r} 0 1 0 ${C+0.01} ${C-r}Z`;}
    else{const big=a1-a0>Math.PI?1:0,[x0,y0]=pt(R,a0),[x1,y1]=pt(R,a1),[x2,y2]=pt(r,a1),[x3,y3]=pt(r,a0);
      d=`M${x0.toFixed(2)} ${y0.toFixed(2)}A${R} ${R} 0 ${big} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}L${x2.toFixed(2)} ${y2.toFixed(2)}A${r} ${r} 0 ${big} 0 ${x3.toFixed(2)} ${y3.toFixed(2)}Z`;}
    a0=a1;
    return `<path d="${d}" fill="${f.c}" data-fatia="${i}" fill-rule="evenodd"><title>${esc(f.k)}: ${brl(f.v)} (${pct(fr)})</title></path>`;}).join('');
  const leg=fatias.map((f,i)=>`<li data-fatia="${i}"${f.lista?' data-grupo="1" class="rl-grupo" title="Toque para ver quais são"':''}><span class="sq" style="background:${f.c}"></span><span class="nm">${esc(f.k)}${f.lista?' <span class="rl-seta" aria-hidden="true">▾</span>':''}</span><span class="vl">${brl(f.v)}</span><span class="pc">${pct(tot?f.v/tot:0)}</span></li>${f.lista?`<li class="rosca-sub"><ul>${f.lista.map(([k,v])=>`<li><span class="nm">${esc(k)}</span><span class="vl">${brl(v)}</span><span class="pc">${pct(tot?v/tot:0)}</span></li>`).join('')}</ul></li>`:''}`).join('');
  return `<div class="rosca" data-tot="${esc(brl(tot))}">
    <div class="rosca-g"><svg viewBox="0 0 200 200" role="img" aria-label="Gráfico de rosca das despesas por categoria">${paths}</svg>
      <div class="rosca-c"><span class="rc-l">Seu gasto real</span><b class="rc-v">${brl(tot)}</b></div></div>
    <ul class="rosca-leg">${leg}</ul></div>`;
}
function nomeCartao(id){const c=CARTOES.find(x=>x.id===id);return c?c.nome:'Cartão removido';}
function faturasDoMes(Yy,m){const c=Yy.cc[m];const g={};c.compras.forEach(x=>{(g[x.cartao]=g[x.cartao]||{id:x.cartao,total:0,n:0,sep:0});g[x.cartao].total+=Number(x.valor)||0;g[x.cartao].sep=cents(g[x.cartao].sep+naCaixinha(x));g[x.cartao].dev=cents((g[x.cartao].dev||0)+guardado(x));g[x.cartao].n++;});return Object.values(g).map(f=>({...f,pago:!!(c.faturas[f.id]||{}).pago,banco:(c.faturas[f.id]||{}).banco}));}
const ICO_VER='<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
const FAT_ABERTA=new Set();
function comprasFatura(id){return S.cc[cur].compras.filter(x=>x.cartao===id).sort((a,b)=>(b.data||'').localeCompare(a.data||''));}
function listaFatura(f){
  return `<div class="fat-lista" id="fat-${esc(f.id)}">${f.itens.map(x=>`<div class="fat-item"><span class="fat-d">${x.data?fmtData(x.data).slice(0,5):''}</span><span class="fat-x"><span class="fat-desc">${esc(x.desc)}${x.total>1?` <span class="note">${x.parcela}/${x.total}</span>`:''}</span><span class="note">${esc(x.cat||'Sem categoria')}${x.terceiro?` · de ${esc(x.quem||'outra pessoa')}`:''}</span></span><span class="fat-v">${brl(x.valor)}</span></div>`).join('')}
    <div class="note fat-rod">Compras que entram na fatura que vence em ${MESL[cur]}. Para editar, use "Ver compras".</div></div>`;
}
function blocoFaturasMes(){
  const fs0=faturasDoMes(S,cur), terc0=S.cc[cur].compras.filter(x=>x.terceiro), sep0=separadasNoMes(ano,cur);
  if(!fs0.length&&!sep0.length) return '';
  const gs={};sep0.forEach(x=>{const k=x.cartao+'|'+x._fy+'|'+x._fm;(gs[k]=gs[k]||{id:x.cartao,fy:x._fy,fm:x._fm,total:0,n:0});gs[k].total+=Number(x.valor)||0;gs[k].n++;});
  const seps=tipoOk(F.tipo,'Despesa')&&!F.cat&&sitOk(F.sit,true)?Object.values(gs).filter(g=>naFaixa(g.total,F.valor)):[];
  const okTipo=tipoOk(F.tipo,'Despesa');
  /* sem filtro de categoria: a fatura inteira passa ou não pelo filtro; com categoria: entram só as compras daquela categoria */
  const fs=!okTipo?[]:!F.cat?fs0.filter(f=>naFaixa(f.total,F.valor)&&sitOk(F.sit,f.pago)).map(f=>({...f,itens:comprasFatura(f.id)}))
    :fs0.map(f=>({...f,itens:comprasFatura(f.id).filter(x=>catOk(F.cat,x.cat)&&naFaixa(x.valor,F.valor)&&sitOk(F.sit,f.pago))})).filter(f=>f.itens.length);
  const terc=tipoOk(F.tipo,'Reembolso')&&!F.cat?terc0.filter(x=>naFaixa(vReemb(x),F.valor)&&sitOk(F.sit,!!x.recebido)):[];
  const manual=S.months[cur].some(x=>x.tipo==='Despesa'&&x.cat==='Cartão de crédito');
  const linhasF=fs.map(f=>{const aberta=!!F.cat||FAT_ABERTA.has(f.id), parcial=!!F.cat, sub=f.itens.reduce((a,x)=>a+(Number(x.valor)||0),0);
    return `<div class="ccrow ccfat${aberta?' aberta':''}"><div><button type="button" class="fat-tog" data-act="fatab" data-card="${esc(f.id)}" aria-expanded="${aberta}" aria-controls="fat-${esc(f.id)}"><span class="fat-seta" aria-hidden="true">▸</span><b>Fatura ${esc(nomeCartao(f.id))}</b></button><div class="note">${parcial?`<b class="fat-filt">${f.itens.length} de ${f.n} ${f.n===1?'compra':'compras'} · ${brl(sub)} de ${brl(f.total)}</b> em ${esc(F.cat)}`:`${f.n} ${f.n===1?'compra':'compras'} · Despesa · categorias de cada compra`}</div>${f.sep?`<button type="button" class="seplink" data-sepver="${esc(f.id)}" aria-haspopup="dialog">${ICO_COFRE} <span>${brl(f.sep)} já separados antes${f.total-f.sep>0.004?` · só ${brl(f.total-f.sep)} pesa neste mês`:' · não pesa neste mês'}</span></button>`:''}</div><div class="ccv">${brl(f.total)}</div><button class="paid ${f.pago?'yes':'no'}" data-act="fatpago" data-card="${esc(f.id)}">${f.pago?'Pago':'A pagar'}</button><button class="chip" data-goto="cartoes">Ver compras</button></div>${aberta?listaFatura(f):''}`;}).join('');
  const linhasT=terc.length?(()=>{const tot=terc.reduce((a,x)=>a+vReemb(x),0), rec=terc.filter(x=>x.recebido).reduce((a,x)=>a+vReemb(x),0), falta=tot-rec;
    const pp={};terc.forEach(x=>{const q=x.quem||'Outra pessoa';pp[q]=(pp[q]||0)+vReemb(x);});
    const nf=terc.filter(x=>!x.recebido).length;
    return `<div class="ccrow"><div><b>Reembolsos dos cartões</b><div class="note">${Object.entries(pp).sort((a,b)=>b[1]-a[1]).map(([q,v])=>`${esc(q)} ${brl(v)}`).join(' · ')}</div><button type="button" class="seplink rblink" data-reemb="1" aria-haspopup="dialog">${ICO_REEMB} <span>${terc.length} ${terc.length===1?'compra':'compras'} de outras pessoas · ${falta>0.004?`${brl(falta)} a receber`:'tudo recebido'}</span></button></div><div class="ccv">${brl(tot)}</div><span class="pill ${nf?'part':'ok'} sep-pill">${nf?`${nf} a receber`:'Recebido'}</span><button class="chip" data-reemb="1">Ver</button></div>`;})():'';
  const linhasS=seps.map(g=>`<div class="ccrow"><div><b>Separado para a fatura ${esc(nomeCartao(g.id))} – ${MESL[g.fm]}${g.fy!==ano?'/'+g.fy:''}</b><button type="button" class="seplink" data-sepmes="${esc(g.id)}|${g.fy}|${g.fm}" aria-haspopup="dialog">${ICO_COFRE} <span>${g.n} ${g.n===1?'compra separada':'compras separadas'} neste mês · já ${g.n===1?'conta':'contam'} nas categorias deste mês</span></button></div><div class="ccv">${brl(g.total)}</div><span class="pill ok sep-pill">${ICO_COFRE} Separado</span><button class="chip" data-gofat="${g.fy}-${g.fm}">Ver compras</button></div>`).join('');
  if(!linhasF&&!linhasT&&!linhasS) return '';
  return `<div class="ccbox"><div class="note" style="font-weight:600;color:var(--ink)">Dos cartões (automático)</div>${linhasS}${linhasF}${linhasT}
    ${manual?'<div class="banner" style="margin-top:8px">Este mês também tem uma fatura lançada à mão na categoria "Cartão de crédito". Se ela é a mesma fatura da aba Cartões, apague a linha manual para não contar duas vezes.</div>':''}</div>`;
}
function viewBoasVindas(){
  return `<div class="welcome">
    <section class="card"><h2>Trazer seus dados</h2><div class="note">Importe um arquivo de backup do app (meu-bolso-backup-….json ou financas-backup-….json). Ele traz todos os lançamentos, metas e patrimônio.</div><button class="btn" data-act="importar">Importar backup</button></section>
    <section class="card"><h2>Começar do zero</h2><div class="note">Comece ${HOJE_ANO} com a planilha vazia.</div><button class="btn ghost" data-act="zero">Começar vazio</button></section>
  </div>`;
}

const ROWS_ANO=()=>[
 ['sec','Entradas'],...cats('Renda').map(k=>['cat','Renda',k]),['tot','Total renda',m=>calc(m).renda],
 ['line','Reembolsos',m=>calc(m).reemb],['line','Transferências',m=>calc(m).transf],['tot','Total de entradas',m=>calc(m).entr],
 ['sec','Saídas'],...[...new Set(cats('Despesa').concat(S.months.flat().filter(x=>x.tipo==='Despesa').map(x=>x.cat).concat(S.cc.flatMap(c=>c.compras.map(x=>x.cat)))))].map(k=>['cat','Despesa',k]),['tot','Total de despesas',m=>calc(m).desp],['tot','Investimentos',m=>calc(m).inv],
 ['sec','Resultado'],['res','Sobra do mês',m=>calc(m).sobra],['line','Gasto real (despesas − reembolsos)',m=>calc(m).greal],
 ['line','Sobrou da renda para poupar',m=>calc(m).renda-calc(m).greal],['pct','Taxa de investimento',m=>calc(m).taxa]];
function viewAno(){
  const mm=[...Array(12).keys()], used=mm.filter(m=>calc(m).n);
  const tot=f=>mm.reduce((a,m)=>a+f(m),0);
  const R=tot(m=>calc(m).renda),G=tot(m=>calc(m).greal),I=tot(m=>calc(m).inv),SO=tot(m=>calc(m).sobra);
  const neg=mm.filter(m=>calc(m).n&&calc(m).sobra<0);
  const body=ROWS_ANO().map(r=>{
    if(r[0]==='sec') return `<tr class="sec"><td colspan="15">${r[1]}</td></tr>`;
    let f=r[2],label=r[1];
    if(r[0]==='cat'){const [,tp,k]=r;label=k;f=m=>sum(m,x=>x.tipo===tp&&x.cat===k);}
    const vals=mm.map(f); if(r[0]==='cat'&&vals.every(v=>!v)) return '';
    const t=vals.reduce((a,b)=>a+b,0), avg=used.length?used.reduce((a,m)=>a+vals[m],0)/used.length:0;
    const fm=r[0]==='pct'?pct:brl0, T=r[0]==='pct'?(R?I/R:0):t, A=r[0]==='pct'?T:avg;
    return `<tr class="${r[0]==='tot'||r[0]==='res'?'tot':''}"><td style="white-space:nowrap;${r[0]==='cat'||r[0]==='line'?'padding-left:16px':''}">${esc(label)}</td>${vals.map(v=>`<td class="num ${r[0]==='res'&&v<0?'neg':''}">${v?fm(v):'–'}</td>`).join('')}<td class="num"><b>${fm(T)}</b></td><td class="num">${fm(A)}</td></tr>`;
  }).join('');
  return `<div style="display:flex;flex-direction:column;gap:16px">
  <div class="kpis">
    <div class="kpi"><span class="l">Renda no ano</span><span class="v">${brl0(R)}</span><span class="s">média ${brl0(used.length?R/used.length:0)}/mês</span></div>
    <div class="kpi"><span class="l">Gasto real no ano</span><span class="v">${brl0(G)}</span><span class="s">média ${brl0(used.length?G/used.length:0)}/mês</span></div>
    <div class="kpi"><span class="l">Investido no ano</span><span class="v">${brl0(I)}</span><span class="s">${pct(R?I/R:0)} da renda</span></div>
    <div class="kpi hl"><span class="l">Sobra acumulada</span><span class="v ${SO<0?'neg':'pos'}">${brl0(SO)}</span><span class="s">soma das sobras mensais</span></div>
    <div class="kpi"><span class="l">Meses no vermelho</span><span class="v ${neg.length?'neg':'pos'}">${neg.length}</span><span class="s">${neg.map(m=>MES[m]).join(', ')||'nenhum'}</span></div>
  </div>
  <section class="card"><h2>Renda, gasto real e investimentos por mês</h2><div class="chart"><canvas id="cAno" aria-label="Gráfico de renda, gasto real e investimentos"></canvas></div></section>
  <section class="card"><h2>Resumo mensal de ${ano}</h2><div class="tbl"><table><thead><tr><th></th>${MES.map(m=>`<th class="num">${m}</th>`).join('')}<th class="num">Total</th><th class="num">Média</th></tr></thead><tbody>${body}</tbody></table></div>
  <div class="note">A média considera só os meses com lançamentos.</div></section></div>`;
}
const tok=n=>getComputedStyle(document.documentElement).getPropertyValue(n).trim();
function chartBase(){return {responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'bottom',labels:{color:tok('--muted'),font:{family:'IBM Plex Sans'},boxWidth:12}},tooltip:{callbacks:{label:c=>c.dataset.label+': '+brl(c.parsed.y)}}},
  scales:{x:{grid:{display:false},ticks:{color:tok('--muted')}},y:{grid:{color:tok('--line')},ticks:{color:tok('--muted'),callback:v=>hide()?'':'R$ '+(v/1000).toLocaleString('pt-BR')+' mil'}}}};}
function chartAno(){ if(!window.Chart) return; const mm=[...Array(12).keys()];
  charts.ano=new Chart(document.getElementById('cAno'),{type:'bar',data:{labels:MES,datasets:[
    {label:'Renda',data:mm.map(m=>calc(m).renda),backgroundColor:tok('--c1'),borderRadius:3},
    {label:'Gasto real',data:mm.map(m=>calc(m).greal),backgroundColor:tok('--c2'),borderRadius:3},
    {label:'Investido',data:mm.map(m=>calc(m).inv),backgroundColor:tok('--c3'),borderRadius:3}]},options:chartBase()});}

function hojeISO(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
function norm(y,m){return {y:y+Math.floor(m/12),m:((m%12)+12)%12};}
/* Em qual fatura (mês de vencimento) cai uma compra: compra no dia do fechamento ou depois vai para a próxima */
function faturaDe(card,iso){const y=+iso.slice(0,4),m=+iso.slice(5,7)-1,d=+iso.slice(8,10);const fecha=m+(d>=card.fecha?1:0);return norm(y,card.vence>card.fecha?fecha:fecha+1);}
function parcelas(total,n){const cents=Math.round(total*100),base=Math.floor(cents/n),resto=cents-base*n;return Array.from({length:n},(_,i)=>(base+(i<resto?1:0))/100);}
function addCompra({cartao,data,desc,cat,valor,n,terceiro,quem,sep,assin,rvTotal}){
  const card=CARTOES.find(c=>c.id===cartao); if(!card) return null;
  const f=faturaDe(card,data), grupo=uid(), vals=parcelas(valor,n), keys=new Set();
  const novas=[];
  vals.forEach((v,i)=>{const t=norm(f.y,f.m+i);const c={id:uid(),grupo,cartao,data,desc,cat,valor:v,parcela:i+1,total:n,terceiro:!!terceiro,quem:terceiro?quem:'',recebido:false,...(sep&&n===1?{sep:true}:{}),...(assin&&n===1?{assin:true}:{})};novas.push(c);yr(t.y).cc[t.m].compras.push(c);keys.add(ccKey(t.y,t.m));});
  if(terceiro&&rvTotal>0) repartirReemb(novas,rvTotal);
  keys.forEach(touch); return f;
}
function cadaCompra(fn){for(const y in Y){Y[y].cc.forEach((c,m)=>c.compras.forEach(x=>fn(x,+y,m,c)));}}
function apagarGrupo(grupo){const keys=new Set();for(const y in Y){Y[y].cc.forEach((c,m)=>{const n=c.compras.length;c.compras=c.compras.filter(x=>x.grupo!==grupo);if(c.compras.length!==n)keys.add(ccKey(+y,m));});}keys.forEach(touch);}
/* Limite: soma de todas as compras (e parcelas futuras) das faturas ainda não pagas */
function limiteUsado(id){let u=0;cadaCompra((x,y,m,c)=>{if(x.cartao===id&&!(c.faturas[id]||{}).pago)u+=Number(x.valor)||0;});return Math.round(u*100)/100;}
function barraLimite(k){
  if(!k.limite) return `<div class="note">Sem limite cadastrado. Informe o limite em "Seus cartões" para acompanhar quanto ainda pode usar.</div>`;
  const usado=limiteUsado(k.id), disp=Math.round((k.limite-usado)*100)/100, fr=Math.max(0,Math.min(1,disp/k.limite)), cls=fr<0.1?'crit':fr<0.3?'warn':'ok';
  return `<div class="lim" role="group" aria-label="Limite do ${esc(k.nome)}"><div class="limtop"><span class="note">Limite disponível</span><span><b class="${disp<0?'neg':''}">${brl(disp)}</b> <span class="note">de ${brl(k.limite)}</span></span></div>
    <div class="limbar" role="progressbar" aria-valuenow="${Math.round(fr*100)}" aria-valuemin="0" aria-valuemax="100"><div class="fill ${cls}" style="width:${fr*100}%"></div></div>
    <div class="note">${disp<0?`Passou ${brl(-disp)} do limite`:`${brl(usado)} em uso (${pct(usado/k.limite)})`} · libera ao marcar a fatura como paga</div></div>`;
}
function viewCartoes(){
  const c=S.cc[cur], fs=faturasDoMes(S,cur), tot=fs.reduce((a,f)=>a+f.total,0), apagar=fs.filter(f=>!f.pago).reduce((a,f)=>a+f.total,0);
  let futuro=0; cadaCompra((x,y,m)=>{if(y>ano||(y===ano&&m>cur))futuro+=Number(x.valor)||0;});
  const prox=[...Array(6).keys()].map(i=>{const t=norm(ano,cur+1+i),Yy=Y[t.y];const vals=CARTOES.map(k=>Yy?Yy.cc[t.m].compras.filter(x=>x.cartao===k.id).reduce((a,x)=>a+(Number(x.valor)||0),0):0);return {t,vals,total:vals.reduce((a,b)=>a+b,0)};});
  const cardOpts=CARTOES.map(k=>`<option value="${esc(k.id)}">${esc(k.nome)}</option>`).join('');
  const fcAtivo=filtrosAtivos(FC);
  if(CCSEL&&!CARTOES.some(k=>k.id===CCSEL)) CCSEL='';
  const desenho=(k,fixo)=>{const f=fs.find(z=>z.id===k.id)||{total:0,n:0,pago:false};const cc=corCartao(k),[,,c1,c2]=cc, usado=k.limite?limiteUsado(k.id):0, livre=Math.round(((k.limite||0)-usado)*100)/100;
    const st=!f.n?'<span class="cc-st">Sem compras</span>':f.pago?'<span class="cc-st ok">Pago</span>':'<span class="cc-st wa">A pagar</span>';
    const tag=fixo?'div':'button';
    return `<${tag} ${fixo?'':`type="button" data-ccsel="${esc(k.id)}" aria-label="Abrir o cartão ${esc(k.nome)}"`} class="ccard${fixo?' grande':''}${corClara(cc)?' claro':''}" style="--c1:${c1};--c2:${c2}">
      <span class="cc-top"><span class="cc-nome">${esc(k.nome)}</span><span class="cc-chip" aria-hidden="true"></span></span>
      <span class="cc-num"><span class="cc-mid"><span class="cc-lbl">Fatura de ${MESL[cur]}</span><span class="cc-val">${brl(f.total)}</span></span><span class="cc-mid cc-lim"><span class="cc-lbl">Limite</span><span class="cc-lv">${k.limite?brl(k.limite):'Não informado'}</span></span></span>
      ${k.limite?`<span class="cc-uso"><span class="cc-tr"><i style="width:${Math.max(0,Math.min(100,usado/k.limite*100))}%"></i></span><span>${livre<0?`Passou ${brl(-livre)} do limite`:`Disponível ${brl(livre)}`}</span></span>`:''}
      <span class="cc-bot"><span>Vence ${String(k.vence).padStart(2,'0')}/${pad(cur)}</span>${st}</span></${tag}>`;};
  const blocoCartao=k=>{
    if(k.id!==CCSEL) return '';
    const lista0=c.compras.map((x,i)=>({...x,_i:i})).filter(x=>x.cartao===k.id).sort((a,b)=>(b.data||'').localeCompare(a.data||'')||(b._i-a._i));
    const lista=lista0.filter(x=>catOk(FC.cat,x.cat)&&naFaixa(x.valor,FC.valor)&&compraSitOk(FC.sit,x));
    const f=fs.find(z=>z.id===k.id)||{total:0,n:0,pago:false};
    const fat=c.faturas[k.id]||{}, banco=fat.banco, dif=banco!=null&&banco!==''?Math.round((Number(banco)-f.total)*100)/100:null;
    const venc=`${String(k.vence).padStart(2,'0')}/${pad(cur)}`;
    const rows=lista.map(x=>`<tr data-cc="${esc(x.id)}">
      <td class="c-desc"><span class="tx-desc">${esc(x.desc)}</span><div class="note">${[x.data?fmtData(x.data):'',x.total>1?`Parcela ${x.parcela} de ${x.total}`:'',x.terceiro?(vReemb(x)<(Number(x.valor)||0)-0.004?`${esc(x.quem||'outra pessoa')} te devolve ${brl(vReemb(x))} (reembolso parcial)`:`de ${esc(x.quem||'outra pessoa')} (vira reembolso)`):''].filter(Boolean).join(' · ')}${guardado(x)&&cents(x.valor-guardado(x))<=0?(x.total===1?` <button type="button" class="septog on" data-act="sepcc" aria-pressed="true" title="Clique se o dinheiro ficou na conta">${ICO_COFRE} Guardado</button>`:` <span class="septog on">${ICO_COFRE} Guardado</span>`):k.separa&&x.total===1?` <button type="button" class="septog ${x.sep?'on':''}" data-act="sepcc" aria-pressed="${x.sep?'true':'false'}" title="${x.sep?'Clique se ainda não separou o dinheiro':'Clique se já separou o dinheiro desta compra'}">${ICO_COFRE} ${x.sep?'Separado':guardado(x)?`Falta separar ${brl(cents(x.valor-guardado(x)))}`:'Não separado'}</button>`:x.sep?` <span class="septog on">${ICO_COFRE} Separado</span>`:''}</div></td>
      <td class="c-cat"><span class="c-cn">${esc(x.cat)}</span></td>
      <td class="num c-val">${brl(x.valor).replace('R$ ','')}</td>
      <td class="c-rec">${x.assin?'<span class="tag-rec" title="Repete todo mês: entra no &quot;Copiar fixos&quot;">assinatura</span>':''}</td>
      <td><div class="acoes"><button class="del edt" data-act="editcc" title="Editar compra" aria-label="Editar compra ${esc(x.desc)}">${ICO_LAPIS}</button><button class="del" data-act="delcc" title="${x.total>1?'Excluir a compra e todas as parcelas':'Excluir compra'}" aria-label="Excluir compra ${esc(x.desc)}">${ICO_LIXO}</button></div></td></tr>`).join('');
    return `<section class="card ccfatura" style="--c1:${corCartao(k)[2]}"><div class="row"><div><h2><span class="ccdot" aria-hidden="true"></span>${esc(k.nome)} · fatura de ${MESL[cur]}</h2><div class="note">Vence em ${venc} · fecha todo dia ${k.fecha}</div></div>
      <div class="row" style="gap:10px"><span style="font-family:var(--display);font-size:22px">${brl(f.total)}</span>${f.n?`<button class="paid ${f.pago?'yes':'no'}" data-act="fatpago" data-card="${esc(k.id)}">${f.pago?'Pago':'A pagar'}</button>`:''}</div></div>
      ${k.separa&&f.n?`<div class="reserva"><div class="limtop"><span class="note">${ICO_COFRE} Reserva para esta fatura${f.dev?` · inclui ${brl(f.dev)} de reembolsos`:''}</span><span><b>${brl(f.sep)}</b> <span class="note">de ${brl(f.total)}</span></span></div>
        <div class="limbar"><div class="fill ok" style="width:${f.total?Math.min(100,f.sep/f.total*100):0}%"></div></div>
        ${avisoReserva(f,k.id)}<button type="button" class="seplink rs-ver" data-sepver="1" aria-haspopup="dialog">Ver tudo o que está guardado</button></div>`:''}
      ${lista0.length?barraFiltrosCC(lista0,true):''}
      ${fcAtivo&&lista0.length?`<div class="note">${lista.length?`Mostrando ${lista.length} de ${lista0.length} ${lista0.length===1?'compra':'compras'} desta fatura.`:'Nenhuma compra desta fatura com esses filtros.'}</div>`:''}
      ${lista.length?`<div class="tbl" id="lanc-cc-${esc(k.id)}"><table><thead><tr><th>Compra</th><th>Categoria</th><th class="num">Valor</th><th class="c-rec">Assinatura</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`:lista0.length?'':`<div class="note">Nenhuma compra nesta fatura.</div>`}
      <div class="metaIn"><label for="banco-${esc(k.id)}">Valor que o banco cobrou</label><input id="banco-${esc(k.id)}" data-banco="${esc(k.id)}" inputmode="decimal" placeholder="opcional" value="${fmtIn(banco)}" ${hide()?'readonly':''}>
        ${dif===null?'<span class="note">Digite para conferir com o que foi lançado.</span>':dif===0?'<span class="pill ok">Confere com o banco</span>':dif>0?`<span class="pill part">Faltam ${brl(dif)} em compras</span><button class="btn ghost" data-act="difcc" data-card="${esc(k.id)}" data-dif="${dif}">Lançar diferença como Outros</button>`:`<span class="pill no">Lançado ${brl(-dif)} a mais que o banco</span>`}</div>
    </section>`;
  };
  const ADD_SVG='<span aria-hidden="true">+</span>';
  /* limite livre de todos os cartões da tela: a mesma conta do "Disponível" de cada um. Cartão estourado conta zero */
  const comLim=CARTOES.filter(k=>k.limite), limTot=comLim.reduce((a,k)=>a+k.limite,0), limLivre=comLim.reduce((a,k)=>a+Math.max(0,k.limite-limiteUsado(k.id)),0), semLim=CARTOES.length-comLim.length;
  const KPIS=`<div class="kpis k3 k4">
    <div class="kpi hl"><span class="l">Faturas de ${MESL[cur]}</span><span class="v">${brl(tot)}</span><span class="s">${fs.length} ${fs.length===1?'cartão':'cartões'} com compras</span></div>
    <div class="kpi"><span class="l">Ainda a pagar</span><span class="v ${apagar?'':'pos'}">${brl(apagar)}</span><span class="s">faturas não marcadas como pagas</span></div>
    <div class="kpi"><span class="l">Parcelas futuras</span><span class="v">${brl(futuro)}</span><span class="s">já comprometido nos próximos meses</span></div>
    <div class="kpi"><span class="l">Limite disponível</span><span class="v">${comLim.length?brl(limLivre):'–'}</span><span class="s">${comLim.length?`de ${brl(limTot)} em ${comLim.length} ${comLim.length===1?'cartão':'cartões'}${semLim?` · ${semLim} sem limite informado`:''}`:'informe o limite no lápis do cartão'}</span></div>
  </div>`;
  if(!CCSEL){
    return `<div style="display:flex;flex-direction:column;gap:16px">
    ${CARTOES.length?KPIS:''}
    <section class="card">
      <div class="row"><div><h2>Seus cartões</h2>${CARTOES.length?'':'<div class="note">Cadastre seu primeiro cartão para começar.</div>'}</div></div>
      ${CARTOES.length?`<div class="addrow"><button class="btn addlanc" type="button" data-act="novaCompra">${ADD_SVG} Adicionar compra no cartão</button><button class="btn ghost addvoz" type="button" data-act="voz" data-card="${esc(CARTOES[0].id)}" title="Lançar falando">${ICO_MIC}<span>Falar</span></button></div>`:''}
      <div class="carteira grade" role="group" aria-label="Seus cartões">${CARTOES.map(k=>desenho(k)).join('')}
        <button type="button" class="ccard novo" data-act="novoCartao" aria-label="Adicionar cartão"><span class="cc-mais" aria-hidden="true">+</span><span>Adicionar cartão</span></button></div>
      ${CARTOES.length?'<div class="note">Toque num cartão para ver a fatura, as compras e os detalhes dele.</div>':''}
    </section></div>`;
  }
  const k=CARTOES.find(z=>z.id===CCSEL), comprasK=c.compras.filter(x=>x.cartao===k.id);
  const proxK=prox.map(p=>({t:p.t,v:p.vals[CARTOES.indexOf(k)]}));
  return `<div style="display:flex;flex-direction:column;gap:16px" class="cctela">
  <div class="ccbarra"><button class="btn ghost voltar" type="button" data-act="ccVoltar"><span aria-hidden="true">←</span> Todos os cartões</button>
    <div class="addrow"><button class="btn ghost addvoz" type="button" data-act="voz" data-card="${esc(k.id)}" title="Lançar falando">${ICO_MIC}<span>Falar</span></button><button class="btn addlanc" type="button" data-act="novaCompra" data-card="${esc(k.id)}">${ADD_SVG} Adicionar compra</button></div></div>
  <div class="grid2">
    <div style="display:flex;flex-direction:column;gap:16px">
      ${blocoCartao(k)}
    </div>
    <aside style="display:flex;flex-direction:column;gap:16px">
      <section class="card ccinfo">${desenho(k,true)}
        <div class="ccrow cardrow" style="border:0;padding-bottom:0"><div><b>${esc(k.nome)}</b><div class="note">Fecha dia ${k.fecha} · vence dia ${k.vence}</div>${k.separa?`<div class="note sepnote">${ICO_COFRE} Separo o dinheiro na hora da compra</div>`:''}</div>
          <div class="acoes"><button class="del edt" data-editcard="${esc(k.id)}" title="Editar cartão" aria-label="Editar cartão ${esc(k.nome)}">${ICO_LAPIS}</button><button class="del" data-delcard="${esc(k.id)}" title="Excluir cartão" aria-label="Excluir cartão ${esc(k.nome)}">${ICO_LIXO}</button></div></div>
        ${barraLimite(k)}
        ${(()=>{const as=comprasK.filter(x=>x.assin);if(!as.length)return '';const t=as.reduce((a,x)=>a+(Number(x.valor)||0),0);return `<div class="ccassin"><div class="limtop"><span class="note">Assinaturas neste cartão</span><b>${brl(t)}/mês</b></div><div class="note">${as.map(x=>esc(x.desc)).join(' · ')}</div><div class="note">Elas entram na próxima fatura pelo botão "Copiar fixos" da aba Mês.</div></div>`;})()}
      </section>
      <section class="card"><h2>Próximas faturas</h2><div class="tbl"><table><thead><tr><th>Mês</th><th class="num">${esc(k.nome)}</th></tr></thead><tbody>${proxK.map(p=>`<tr><td class="mo">${MES[p.t.m]}/${String(p.t.y).slice(2)}</td><td class="num">${p.v?brl(p.v):'–'}</td></tr>`).join('')}</tbody></table></div>
        <div class="note">Só parcelas já lançadas. Compras novas entram conforme você lança.</div></section>
    </aside>
  </div></div>`;
}
function previewCompra(){
  const el=document.getElementById('cfPrev'); if(!el) return;
  const card=CARTOES.find(c=>c.id===document.getElementById('cfCartao').value), data=document.getElementById('cfData').value;
  const v=parseBR(document.getElementById('cfValor').value), n=+document.getElementById('cfParc').value||1, quem=document.getElementById('cfQuem').value.trim();
  const sb=document.getElementById('cfSepBox'); if(sb){const ok=!!(card&&card.separa&&n===1);sb.hidden=!ok;if(!ok)document.getElementById('cfSep').checked=false;}
  if(!card||!/^\d{4}-\d\d-\d\d$/.test(data)){el.textContent='';return;}
  const f=faturaDe(card,data);
  el.textContent=`Entra na fatura de ${MESL[f.m]}/${f.y} (vence ${String(card.vence).padStart(2,'0')}/${pad(f.m)})`+(v&&n>1?` · ${n}x de ${brl(parcelas(v,n)[0])}, até ${MES[norm(f.y,f.m+n-1).m]}/${norm(f.y,f.m+n-1).y}`:'')+(quem?` · vira reembolso a receber de ${quem}`:'')+(n===1&&document.getElementById('cfSep')&&document.getElementById('cfSep').checked?` · conta como despesa de ${MESL[+data.slice(5,7)-1]} (dinheiro já separado)`:'')+(card.limite&&v>card.limite-limiteUsado(card.id)?` · Atenção: passa do limite disponível (${brl(card.limite-limiteUsado(card.id))})`:'');
}
/* ============================================================
   Metas: cada meta tem valor, prazo e depósitos. O depósito é um
   lançamento de Investimento da aba Mês com o campo "meta" = id da meta
   (é o lastro: uma informação só, vista nos dois lugares).
   ============================================================ */
const semPeriodo=()=>tab==='metas'&&(!!METASEL||METAV!=='ano');   // as metas valem para todos os anos
let METAV='ativas', METASEL='';   // 'ativas' | 'feitas' | 'ano' ; meta aberta
const META_ICO={alvo:['Outra','<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8"/>'],carro:['Carro','<path d="M4 16v-4l2-5h12l2 5v4zM4 12h16M7 16v2.5M17 16v2.5"/>'],viagem:['Viagem','<path d="M10.5 13.5L3 11l1.5-1.5 7 .5 4.8-4.8c.9-.9 2.6-1.2 3.2-.7.5.6.2 2.3-.7 3.2L14 12.5l.5 7L13 21z"/>'],casa:['Casa','<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>'],reserva:['Reserva','<path d="M12 3l7.5 3v5.5c0 4.5-3 7.8-7.5 9.5-4.5-1.7-7.5-5-7.5-9.5V6zM9 12l2.2 2.2L15.2 10"/>'],dinheiro:['Dinheiro','<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6.5 9.5v.01M17.5 14.5v.01"/>'],estudo:['Estudos','<path d="M2.5 9.5L12 5l9.5 4.5L12 14zM6.5 11.5V16c3 2.5 8 2.5 11 0v-4.5M21.5 9.5V15"/>'],eletronico:['Eletrônico','<rect x="7" y="3" width="10" height="18" rx="2.2"/><path d="M11 17.8h2"/>'],familia:['Família','<path d="M12 20s-8-4.6-8-10.3A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 8 2.7C20 15.4 12 20 12 20z"/>']};
const META_COR=['#1f7a54','#2563eb','#7c3aed','#0e7490','#ea580c','#db2777','#b07d12','#dc2626'];
const mtIco=k=>svgN((META_ICO[k]||META_ICO.alvo)[1]);
const metaDe=id=>METAS.find(z=>z.id===id);
const metasAtivas=()=>METAS.filter(z=>!z.concluida);
const mesIdx=iso=>+iso.slice(0,4)*12+ +iso.slice(5,7)-1;
const mesNome=i=>`${MESL[((i%12)+12)%12].toLowerCase()} de ${Math.floor(i/12)}`;
const cent=v=>Math.ceil(v*100-1e-6)/100;
function cadaInvest(fn){for(const y in Y)Y[y].months.forEach((l,m)=>l.forEach((x,i)=>{if(x.tipo==='Investimento')fn(x,+y,m,i);}));}
function metaItens(id){const l=[];cadaInvest((x,y,m,i)=>{if(x.meta===id)l.push({x,y,m,i});});return l.sort((a,b)=>(b.y*12+b.m)-(a.y*12+a.m)||(b.x.data||'').localeCompare(a.x.data||''));}
/* quanto falta e quanto guardar por mês (conta simples, sem rendimentos) */
function planoMeta(alvo,guard,depMes,ate){
  const h=new Date(), H=h.getFullYear()*12+h.getMonth(), n=mesIdx(ate)-H+1, falta=Math.max(0,Math.round((alvo-guard)*100)/100), venceu=falta>0&&ate<hojeISO();
  const noMes=n>0?cent(Math.max(0,alvo-(guard-depMes))/n):falta, faltaMes=Math.max(0,Math.round((noMes-depMes)*100)/100), emDia=depMes>0&&faltaMes<0.01;
  return {H,n,falta,venceu,noMes,faltaMes,emDia,porMes:falta<=0?0:emDia&&n>1?cent(falta/(n-1)):noMes,meses:emDia&&n>1?n-1:Math.max(1,n)};
}
function calcMeta(M){
  const its=metaItens(M.id), so=a=>Math.round(a.reduce((s,d)=>s+(Number(d.x.valor)||0),0)*100)/100, ini=Number(M.inicial)||0, h=new Date(), H=h.getFullYear()*12+h.getMonth();
  const guard=Math.round((ini+so(its.filter(d=>d.x.pago)))*100)/100, prev=so(its.filter(d=>!d.x.pago)), depMes=so(its.filter(d=>d.x.pago&&d.y*12+d.m===H)), P=planoMeta(M.alvo,guard,depMes,M.ate);
  const I=Math.min(H,mesIdx(M.criada||hojeISO()),...its.map(d=>d.y*12+d.m)), tot=Math.max(1,mesIdx(M.ate)-I+1), esperado=ini+(M.alvo-ini)*Math.min(1,(H-I)/tot);
  const media=(guard-ini)/(H-I+1), chega=P.falta>0&&media>0?H+Math.ceil(P.falta/media):null;
  const st=P.falta<=0?['ok','Meta batida']:P.venceu?['no','Prazo vencido']:guard+0.01<esperado?['part','Abaixo do plano']:['ok','No ritmo'];
  return {...P,its,guard,prev,depMes,atras:Math.max(0,esperado-guard),fr:M.alvo?guard/M.alvo:0,st,media,chega};
}
const metaTag=x=>{const M=x.meta&&x.tipo==='Investimento'?metaDe(x.meta):null;return M?`<span class="mt-tag" style="--mc:${M.cor}">${mtIco(M.icone)}${esc(M.nome)}</span>`:'';};
let semMeta=()=>{const l=[];cadaInvest((x,y,m,i)=>{if(!x.meta||!metaDe(x.meta))l.push({x,y,m,i});});return l.sort((a,b)=>(b.y*12+b.m)-(a.y*12+a.m)||(b.x.data||'').localeCompare(a.x.data||''));};
/* nome da meta com o desenho e a cor dela; na lista, mostra também quanto já foi guardado */
function metaRot(id,lista){const M=metaDe(id);if(!M)return `<span class="mt-op"><i class="mt-ico mt-sem">${svgN('<circle cx="12" cy="12" r="8"/><path d="M6.5 17.5l11-11"/>')}</i><span>Nenhuma meta${lista?'<small>Conta só na Meta do ano</small>':''}</span></span>`;
  const c=lista&&calcMeta(M);return `<span class="mt-op" style="--mc:${M.cor}"><i class="mt-ico">${mtIco(M.icone)}</i><span>${esc(M.nome)}${lista?`<small>${brl(c.guard)} de ${brl(M.alvo)}</small>`:''}</span></span>`;}
/* campo "Para qual meta?" das janelas de lançamento (só em Investimento) */
const campoMeta=(p,tipo,sel)=>`<div class="ed-full ed-lab" id="${p}MetaBox" ${tipo==='Investimento'&&METAS.length?'':'hidden'}><span>Para qual meta? <span class="note">(entra como depósito na aba Metas)</span></span><div class="catpick" data-kind="meta"><input type="hidden" id="${p}Meta" value="${esc(metaDe(sel)?sel:'')}">
    <button type="button" class="field cp-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="Para qual meta?"><span class="cp-txt">${metaRot(sel)}</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
    <div class="cp-menu" role="listbox" hidden></div></div></div>`;
function barraMeta(M,c){return `<div class="mt-bar" role="progressbar" aria-label="${esc(M.nome)}" aria-valuenow="${Math.round(Math.min(1,c.fr)*100)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${Math.min(100,Math.max(c.guard>0?1.5:0,c.fr*100))}%"></i></div>
  <div class="mt-lin"><span><b>${brl(c.guard)}</b> guardados</span><b>${pct(Math.min(1,c.fr))}</b></div>`;}
const mtRod=M=>`<div class="mt-rod"><span>${svgN('<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 5H4.5v1.5A3.5 3.5 0 0 0 8 10M16 5h3.5v1.5A3.5 3.5 0 0 1 16 10M12 13v4M8.5 20h7M10 17h4"/>')}${brl(M.alvo)}</span><span>${ICO_CAL}${M.concluida?'Concluída em '+fmtData(M.concluida):fmtData(M.ate)}</span></div>`;
function fraseMeta(M,c){
  if(c.falta<=0) return 'Você já juntou o valor desta meta.';
  if(c.venceu) return `O prazo passou e ainda faltam <b>${brl(c.falta)}</b>. Mude a data para recalcular.`;
  if(c.emDia) return c.n>1?`${MESL[c.H%12]} já está garantido. A partir de ${MESL[(c.H+1)%12].toLowerCase()}, guarde <b>${brl(c.porMes)}</b> por mês.`:`${MESL[c.H%12]} já está garantido.`;
  return `Guarde <b>${brl(c.porMes)}</b> por mês para chegar a tempo.`;
}
function viewMetas(){
  if(METASEL&&!metaDe(METASEL)) METASEL='';
  if(METASEL) return telaMeta(metaDe(METASEL));
  const at=metasAtivas(), fe=METAS.filter(z=>z.concluida);
  const seg=`<div class="mt-seg" role="group" aria-label="Mostrar">${[['ativas',`Em andamento${at.length?` (${at.length})`:''}`],['feitas',`Concluídas${fe.length?` (${fe.length})`:''}`],['ano','Meta do ano']].map(([k,t])=>`<button type="button" data-mtv="${k}" class="${METAV===k?'on':''}" aria-pressed="${METAV===k}">${t}</button>`).join('')}</div>`;
  if(METAV==='ano') return `<div class="mt-pg">${seg}${viewMetaAno()}</div>`;
  const lista=METAV==='feitas'?fe:at, cs=lista.map(M=>({M,c:calcMeta(M)}));
  if(METAV==='ativas') cs.sort((a,b)=>a.M.ate.localeCompare(b.M.ate));
  const cartao=({M,c})=>`<button type="button" class="mt-card" data-mt="abrir" data-id="${esc(M.id)}" style="--mc:${M.cor}"><span class="mt-top"><i class="mt-ico">${mtIco(M.icone)}</i><b>${esc(M.nome)}</b>${M.concluida?'<span class="pill ok">Concluída</span>':`<span class="pill ${c.st[0]}">${c.st[1]}</span>`}</span>${barraMeta(M,c)}${mtRod(M)}${M.concluida?'':`<span class="mt-dica">${fraseMeta(M,c)}</span>`}</button>`;
  const soma=(a,f)=>a.reduce((s,x)=>s+f(x),0), porMes=soma(cs,z=>z.c.venceu?0:z.c.porMes), livres=semMeta().filter(d=>d.x.pago), h=new Date(), rendaMes=(()=>{const c=calc(h.getMonth(),yr(h.getFullYear()));return c.renda;})();
  const kpis=METAV==='ativas'&&at.length?`<div class="kpis k3">
    <div class="kpi hl"><span class="l">Guardado nas metas</span><span class="v">${brl(soma(cs,z=>z.c.guard))}</span><span class="s">de ${brl(soma(cs,z=>z.M.alvo))}</span></div>
    <div class="kpi"><span class="l">Guardar por mês</span><span class="v">${brl(porMes)}</span><span class="s">para cumprir todas no prazo${rendaMes>0&&porMes>0&&!hide()?` · ${pct(porMes/rendaMes)} da renda deste mês`:''}</span></div>
    <div class="kpi"><span class="l">Investido sem meta</span><span class="v">${brl(soma(livres,d=>Number(d.x.valor)||0))}</span><span class="s">${livres.length?'abra uma meta para vincular':'tudo já tem um objetivo'}</span></div></div>`:'';
  const vazio=METAV==='feitas'?'<section class="card"><h2>Nenhuma meta concluída ainda</h2><div class="note">Quando você juntar o valor de uma meta, ela pode ser concluída e vem para cá.</div></section>'
    :`<section class="card mt-vazio"><h2>Qual é o seu próximo objetivo?</h2><div class="note">Diga o valor e a data. O app calcula quanto guardar por mês e acompanha os depósitos.</div><div class="mt-sug">${['viagem','carro','casa','reserva','estudo','alvo'].map((k,i)=>`<button type="button" data-mt="nova" data-ico="${k}" style="--mc:${META_COR[i]}"><i class="mt-ico">${mtIco(k)}</i>${META_ICO[k][0]}</button>`).join('')}</div></section>`;
  return `<div class="mt-pg">${seg}${kpis}${lista.length&&METAV==='ativas'?`<button type="button" class="btn mt-nova" data-mt="nova"><span aria-hidden="true">+</span> Nova meta</button>`:''}${lista.length?`<div class="mt-grade">${cs.map(cartao).join('')}</div>`:vazio}</div>`;
}
function telaMeta(M){
  const c=calcMeta(M), ini=Number(M.inicial)||0, livres=semMeta().length;
  const dep=d=>`<li><div class="mt-dq"><b>${esc(d.x.desc)}</b><small>${d.x.data?fmtData(d.x.data):`${MESL[d.m]} de ${d.y}`} · ${esc(d.x.cat||'Investimento')}</small></div><b class="mt-dv">${brl(d.x.valor)}</b><div class="mt-da"><button type="button" class="paid ${d.x.pago?'yes':'no'}" data-mt="pago" data-dep="${esc(d.x.id)}">${d.x.pago?'Guardado':'A guardar'}</button><button type="button" class="del edt" data-mt="depedit" data-dep="${esc(d.x.id)}" aria-label="Editar depósito">${ICO_LAPIS}</button><button type="button" class="del" data-mt="depdel" data-dep="${esc(d.x.id)}" aria-label="Tirar depósito">${ICO_LIXO}</button></div></li>`;
  const hojeM=MESL[c.H%12];
  return `<div class="mt-pg" style="--mc:${M.cor}">
  <div class="mt-barra"><button class="btn ghost voltar" type="button" data-mt="voltar"><span aria-hidden="true">←</span> Todas as metas</button><div class="acoes"><button type="button" class="del edt" data-mt="editar" title="Editar meta" aria-label="Editar meta ${esc(M.nome)}">${ICO_LAPIS}</button><button type="button" class="del" data-mt="excluir" title="Excluir meta" aria-label="Excluir meta ${esc(M.nome)}">${ICO_LIXO}</button></div></div>
  <div class="mt-duas"><div class="mt-col">
    <section class="mt-card mt-fixo"><div class="mt-top"><i class="mt-ico">${mtIco(M.icone)}</i><b role="heading" aria-level="2">${esc(M.nome)}</b><span class="pill ${M.concluida?'ok':c.st[0]}">${M.concluida?'Concluída':c.st[1]}</span></div>${barraMeta(M,c)}${mtRod(M)}</section>
    ${M.concluida?`<button type="button" class="btn ghost" data-mt="reabrir">Reabrir esta meta</button>`:c.falta<=0?`<section class="card mt-fim"><h2>Você chegou lá!</h2><div class="note">Conclua a meta agora ou deixe ativa para continuar guardando.</div><button type="button" class="btn" data-mt="concluir">Concluir meta</button></section>`
    :`<section class="card mt-plano"><div class="mt-pl"><span class="note">${c.venceu?'Faltam':c.emDia?`Guarde por mês a partir de ${MESL[(c.H+1)%12].toLowerCase()}`:'Guarde por mês'}</span><b>${brl(c.venceu?c.falta:c.porMes)}</b></div>
      <div class="note">${c.venceu?'O prazo desta meta já passou. Toque no lápis e escolha uma nova data.':`Faltam ${brl(c.falta)} em ${c.meses} ${c.meses===1?'mês':'meses'}, sem contar rendimentos.`}</div>
      ${c.venceu?'':`<div class="mt-mes"><span>${hojeM}</span><span class="mt-mb"><i style="width:${c.noMes?Math.min(100,c.depMes/c.noMes*100):100}%"></i></span><span>${c.faltaMes>=0.01?`falta ${brl(c.faltaMes)}`:'garantido ✓'}</span></div>`}
      ${c.st[0]==='part'?`<div class="note">Hoje você está ${brl(c.atras)} abaixo do planejado.</div>`:''}
      ${c.prev?`<div class="note">${brl(c.prev)} lançados como "a guardar" ainda não contam.</div>`:''}
      ${c.chega&&!c.venceu?`<div class="note">No seu ritmo de hoje (${brl(c.media)} por mês), você chega em <b>${mesNome(c.chega)}</b>${c.chega>mesIdx(M.ate)?', depois do prazo':''}.</div>`:''}</section>`}
  </div>
  <section class="card mt-deps"><div class="row"><h2>Depósitos</h2><span class="note">${c.its.length+(ini?1:0)} no total</span></div>
    ${M.concluida?'':`<div class="mt-bts"><button type="button" class="btn" data-mt="depositar"><span aria-hidden="true">+</span> Adicionar depósito</button>${livres?`<button type="button" class="btn ghost" data-mt="vincular">Usar investimento já lançado</button>`:''}</div>`}
    ${c.its.length||ini?`<ul class="mt-lista">${c.its.map(dep).join('')}${ini?`<li><div class="mt-dq"><b>Já guardado antes</b><small>informado ao criar a meta, sem lançamento</small></div><b class="mt-dv">${brl(ini)}</b></li>`:''}</ul>`:'<div class="note">Nenhum depósito ainda. Cada depósito também aparece na aba Mês, como investimento.</div>'}
  </section></div></div>`;
}
/* ---------- janelas ---------- */
function janelaBase(html,classe){
  const ant=document.activeElement, w=document.createElement('div'); w.className='modal-fundo '+(classe||''); w.innerHTML=html;
  const fim=()=>{document.removeEventListener('keydown',k);w.remove();ant&&ant.isConnected&&ant.focus();}, k=e=>{if(e.key==='Escape'&&!e.defaultPrevented){e.preventDefault();fim();}};
  w.addEventListener('click',e=>{if(e.target.closest('[data-r]')||e.target===w)fim();});
  document.addEventListener('keydown',k); document.body.appendChild(w); return {w,fim,q:i=>w.querySelector('#'+i)};
}
function janelaMeta(id,ico){
  const M=id?metaDe(id):null, k=M||{nome:ico&&ico!=='alvo'?META_ICO[ico][0]:'',alvo:'',ate:'',inicial:0,icone:ico||'alvo',cor:META_COR[METAS.length%META_COR.length]}, h=new Date();
  const {w,fim,q}=janelaBase(`<form class="modal modal-lista modal-edit" role="dialog" aria-modal="true" aria-labelledby="mtT" novalidate>
    <div class="sj-top"><div><h2 id="mtT">${M?'Editar meta':'Nova meta'}</h2><div class="note">O app calcula quanto guardar por mês</div></div><button type="button" class="sj-x" data-r="0" aria-label="Fechar">×</button></div>
    <div class="ed-grid">
      <label class="ed-full">Nome da meta<input class="field" id="mtNome" maxlength="40" value="${esc(k.nome)}" placeholder="Ex.: Carro novo" required></label>
      <label>Quanto custa? (R$)<input class="field" id="mtAlvo" inputmode="decimal" autocomplete="off" value="${k.alvo&&!hide()?fmtMoeda(k.alvo):''}" placeholder="0,00" required></label>
      <label>Até quando?<input class="field" type="date" id="mtAte" value="${k.ate}" min="${M?'':hojeISO()}" required></label>
      <label class="ed-full"><span>Já tem algum valor guardado? (R$) <span class="note">(opcional)</span></span><input class="field" id="mtIni" inputmode="decimal" autocomplete="off" value="${k.inicial&&!hide()?fmtMoeda(k.inicial):''}" placeholder="0,00"></label>
      <div class="ed-full mt-conta" id="mtConta" aria-live="polite"></div>
      <div class="ed-full form-lab">Desenho<div class="mt-icos" role="radiogroup" aria-label="Desenho da meta">${Object.entries(META_ICO).map(([i,[n]])=>`<label title="${n}"><input type="radio" name="mtIco" value="${i}" ${i===k.icone?'checked':''} aria-label="${n}"><span>${mtIco(i)}</span></label>`).join('')}</div></div>
      <div class="ed-full form-lab">Cor<div class="mt-cores" role="radiogroup" aria-label="Cor da meta">${META_COR.map(c=>`<label><input type="radio" name="mtCor" value="${c}" ${c===k.cor?'checked':''} aria-label="Cor ${c}"><span style="background:${c}"></span></label>`).join('')}</div></div>
    </div>
    <div class="modal-bt"><button type="button" class="btn cancela" data-r="0">Cancelar</button><button type="submit" class="btn">${M?'Salvar':'Criar meta'}</button></div></form>`,noCelular()?'unica':'');
  const val=(i,ant)=>hide()&&!q(i).value?Number(ant)||0:parseBR(q(i).value);
  const conta=()=>{const a=val('mtAlvo',k.alvo), i=val('mtIni',k.inicial), d=q('mtAte').value; w.querySelector('.modal').style.setProperty('--mc',w.querySelector('[name=mtCor]:checked').value);
    if(!(a>0)||!/^\d{4}-\d\d-\d\d$/.test(d)){q('mtConta').innerHTML='Preencha o valor e a data para ver quanto guardar por mês.';return;}
    const its=M?metaItens(M.id).filter(z=>z.x.pago):[], g=i+its.reduce((s,z)=>s+z.x.valor,0), H=h.getFullYear()*12+h.getMonth(), P=planoMeta(a,g,its.filter(z=>z.y*12+z.m===H).reduce((s,z)=>s+z.x.valor,0),d);
    q('mtConta').innerHTML=d<hojeISO()?'Essa data já passou. Escolha uma data à frente.':P.falta<=0?'Com o que você já guardou, esta meta está batida.':`<span>Guarde por mês</span><b>${brl(P.porMes)}</b><span>${P.meses===1?'neste mês':`durante ${P.meses} meses`}${P.emDia?`, a partir de ${MESL[(H+1)%12].toLowerCase()}`:''} · sem contar rendimentos</span>`;};
  w.addEventListener('input',conta); w.addEventListener('change',conta); conta();
  w.querySelector('form').addEventListener('submit',e=>{e.preventDefault();
    const nome=q('mtNome').value.trim(), alvo=val('mtAlvo',k.alvo), ate=q('mtAte').value, ini=val('mtIni',k.inicial);
    if(!nome){avisoCampo(q('mtNome'),'Dê um nome para a meta (ex.: Carro novo).');return;}
    if(!(alvo>0)){avisoCampo(q('mtAlvo'),'Digite o valor da meta, maior que zero.');return;}
    if(!/^\d{4}-\d\d-\d\d$/.test(ate)||(ate<hojeISO()&&ate!==k.ate)){avisoCampo(q('mtAte'),'Escolha uma data a partir de hoje.');return;}
    const d={nome,alvo,ate,inicial:ini||0,icone:w.querySelector('[name=mtIco]:checked').value,cor:w.querySelector('[name=mtCor]:checked').value};
    if(M)Object.assign(M,d);else{const n={id:uid(),criada:hojeISO(),...d};METAS.push(n);METASEL=n.id;METAV='ativas';}
    touch('metas'); fim(); tab='metas'; render(); if(!M){voltarAoTopo();showBanner(`Meta "${nome}" criada.`);}});
  if(!matchMedia('(pointer:coarse)').matches) q('mtNome').focus();
}
function janelaDeposito(M){
  const c=calcMeta(M), sug=c.falta<=0?0:Math.min(c.falta,c.faltaMes>=0.01?c.faltaMes:c.porMes);
  const {w,fim,q}=janelaBase(`<form class="modal modal-lista modal-edit" role="dialog" aria-modal="true" aria-labelledby="dpT" novalidate>
    <div class="sj-top"><div><h2 id="dpT">Adicionar depósito</h2><div class="note">${esc(M.nome)}</div></div><button type="button" class="sj-x" data-r="0" aria-label="Fechar">×</button></div>
    <div class="ed-grid">
      <label>Valor (R$)<input class="field" id="dpVal" inputmode="decimal" autocomplete="off" placeholder="0,00" required></label>
      <label>Data<input class="field" type="date" id="dpData" value="${hojeISO()}" required></label>
      ${sug>0&&!hide()?`<button type="button" class="chip ed-full mt-usar" id="dpSug">Usar o valor sugerido: ${brl(sug)}</button>`:''}
      <label class="ed-full">Descrição<input class="field" id="dpDesc" maxlength="60" value="${esc(M.nome)}"></label>
      <div class="ed-lab ed-full">Onde está guardado${catPick('dpCat','Investimento','')}</div>
      <label class="ed-full ed-chk"><input type="checkbox" id="dpPago" checked> <span>Já guardei este valor</span></label>
      <div class="ed-full mt-conta" id="dpInfo"></div>
    </div>
    <div class="modal-bt"><button type="button" class="btn cancela" data-r="0">Cancelar</button><button type="submit" class="btn">Adicionar</button></div></form>`,noCelular()?'unica':'');
  const info=()=>{const d=q('dpData').value;q('dpInfo').textContent=/^\d{4}-\d\d-\d\d$/.test(d)?`Entra na aba Mês de ${MESL[+d.slice(5,7)-1].toLowerCase()} como investimento${q('dpPago').checked?' e sai do saldo':', ainda a guardar'}.`:'';};
  if(q('dpSug'))q('dpSug').onclick=()=>{q('dpVal').value=fmtMoeda(sug);};
  q('dpData').addEventListener('change',info); q('dpPago').addEventListener('change',info); info();
  w.querySelector('form').addEventListener('submit',e=>{e.preventDefault();
    const v=parseBR(q('dpVal').value), d=q('dpData').value;
    if(!(v>0)){avisoCampo(q('dpVal'),'Digite um valor maior que zero, só com números (ex.: 500,00).');return;}
    if(!/^\d{4}-\d\d-\d\d$/.test(d)){avisoCampo(q('dpData'),'Escolha a data do depósito.');return;}
    if(faltaCat('dpCat')) return;
    const y=+d.slice(0,4), m=+d.slice(5,7)-1, antes=calcMeta(M).guard;
    yr(y).months[m].push({id:uid(),data:d,desc:q('dpDesc').value.trim()||M.nome,tipo:'Investimento',cat:q('dpCat').value,valor:v,pago:q('dpPago').checked,fixo:false,meta:M.id});
    yr(y).keep=true; touch(monthKey(y,m)); fim(); render(); showBanner(`Depósito de ${brl(v)} em "${M.nome}". Ele também está na aba Mês de ${MESL[m]}.`); metaBatida(M,antes);});
  if(!matchMedia('(pointer:coarse)').matches) q('dpVal').focus();
}
function janelaVincular(M){
  const l=semMeta();
  const {w,fim}=janelaBase(`<form class="modal modal-lista" role="dialog" aria-modal="true" aria-labelledby="vcT"><div class="sj-top"><div><h2 id="vcT">Usar investimento já lançado</h2><div class="note">Marque os que fazem parte de "${esc(M.nome)}"</div></div><button type="button" class="sj-x" data-r="0" aria-label="Fechar">×</button></div>
    <div class="mt-vinc">${l.map((d,i)=>`<label><input type="checkbox" value="${i}"><span><b>${esc(d.x.desc)}</b><small>${d.x.data?fmtData(d.x.data):`${MESL[d.m]} de ${d.y}`} · ${esc(d.x.cat||'Investimento')}${d.x.pago?'':' · a guardar'}</small></span><b>${brl(d.x.valor)}</b></label>`).join('')}</div>
    <div class="sj-tot"><span>Selecionado</span><b id="vcTot">${brl(0)}</b></div>
    <div class="modal-bt"><button type="button" class="btn cancela" data-r="0">Cancelar</button><button type="submit" class="btn" disabled>Vincular</button></div></form>`,noCelular()?'unica':'');
  const marc=()=>[...w.querySelectorAll('.mt-vinc input:checked')].map(i=>l[+i.value]);
  w.addEventListener('change',()=>{const a=marc();w.querySelector('#vcTot').textContent=brl(a.reduce((s,d)=>s+(Number(d.x.valor)||0),0));w.querySelector('[type=submit]').disabled=!a.length;});
  w.querySelector('form').addEventListener('submit',e=>{e.preventDefault();const a=marc(), antes=calcMeta(M).guard;if(!a.length)return;
    a.forEach(d=>{d.x.meta=M.id;}); new Set(a.map(d=>monthKey(d.y,d.m))).forEach(k=>touch(k));
    fim(); render(); showBanner(`${a.length} ${a.length===1?'investimento vinculado':'investimentos vinculados'} a "${M.nome}".`); metaBatida(M,antes);});
}
/* chegou a 100%: pergunta se conclui ou continua guardando */
function metaBatida(M,antes){
  if(!M||M.concluida||antes>=M.alvo||calcMeta(M).guard+0.004<M.alvo) return;
  const {w,fim}=janelaBase(`<div class="modal mt-festa" role="alertdialog" aria-modal="true" aria-labelledby="mbT" style="--mc:${M.cor}"><i class="mt-ico">${mtIco(M.icone)}</i><h2 id="mbT">Você atingiu 100% da meta!</h2><p>"${esc(M.nome)}" chegou a ${brl(M.alvo)}. Você pode concluir agora ou manter ativa para continuar guardando.</p><div class="modal-bt"><button type="button" class="btn ghost" data-r="0">Manter ativa</button><button type="button" class="btn" id="mbOk">Concluir meta</button></div></div>`);
  w.querySelector('#mbOk').onclick=()=>{fim();concluirMeta(M);}; w.querySelector('#mbOk').focus();
}
function concluirMeta(M){M.concluida=hojeISO();touch('metas');METASEL='';METAV='feitas';if(tab!=='metas')tab='metas';render();voltarAoTopo();showBanner(`Meta "${M.nome}" concluída. Parabéns!`);}
document.getElementById('view').addEventListener('click',e=>{
  const s=e.target.closest('[data-mtv]'); if(s){METAV=s.dataset.mtv;render();return;}
  const b=e.target.closest('[data-mt]'); if(!b) return; const a=b.dataset.mt, M=metaDe(METASEL), d=b.dataset.dep&&M?metaItens(M.id).find(z=>z.x.id===b.dataset.dep):null;
  if(a==='abrir'){METASEL=b.dataset.id;render();voltarAoTopo();}
  else if(a==='voltar'){METASEL='';render();voltarAoTopo();}
  else if(a==='nova')janelaMeta('',b.dataset.ico);
  else if(!M)return;
  else if(a==='editar')janelaMeta(M.id);
  else if(a==='depositar')janelaDeposito(M);
  else if(a==='vincular')janelaVincular(M);
  else if(a==='concluir')concluirMeta(M);
  else if(a==='reabrir'){delete M.concluida;METAV='ativas';touch('metas');render();}
  else if(a==='excluir')confirmar({titulo:'Excluir esta meta?',texto:`A meta <b>${esc(M.nome)}</b> será excluída. ${metaItens(M.id).length?'Os depósitos dela continuam na aba Mês, como investimentos sem meta.':''} Isso não pode ser desfeito.`}).then(ok=>{if(!ok)return;const ks=new Set();metaItens(M.id).forEach(z=>{delete z.x.meta;ks.add(monthKey(z.y,z.m));});METAS=METAS.filter(z=>z.id!==M.id);ks.forEach(k=>touch(k));touch('metas');METASEL='';render();voltarAoTopo();});
  else if(!d)return;
  else if(a==='pago'){const antes=calcMeta(M).guard;d.x.pago=!d.x.pago;touch(monthKey(d.y,d.m));render();metaBatida(M,antes);}
  else if(a==='depedit'){const g=[ano,S,cur];ano=d.y;S=yr(d.y);cur=d.m;try{janelaEditar(d.i);}finally{[ano,S,cur]=g;}}
  else if(a==='depdel')folha('Tirar este depósito',[{i:svgN('<path d="M9 15l6-6M10.5 6.5l1-1a4 4 0 0 1 6 6l-1 1M13.5 17.5l-1 1a4 4 0 0 1-6-6l1-1M4 4l16 16"/>'),t:'Só tirar da meta',s:`Continua na aba Mês de ${MESL[d.m]}, como investimento`,f:()=>{delete d.x.meta;touch(monthKey(d.y,d.m));render();}},
    {i:ICO_LIXO,t:'Excluir o lançamento',s:'Sai da meta e da aba Mês, e o valor volta ao saldo',f:()=>{const l=yr(d.y).months[d.m],i=l.indexOf(d.x);if(i>=0)l.splice(i,1);touch(monthKey(d.y,d.m));render();}}]);
});
/* objetivo de investimento do ano (a aba Metas de antes) */
function viewMetaAno(){
  const C=S.config, meta=Number(C.meta)||0; let acc=0;
  const real=[...Array(12).keys()].map(m=>calc(m).invPago), tot=real.reduce((a,b)=>a+b,0), p=meta?tot/meta:0;
  const rows=real.map((r,m)=>{acc+=r;const pl=Number(C.plan[m])||0;
    const st=r===0?(pl?'<span class="pill no">Não feito</span>':'<span class="note">–</span>'):r>=pl?'<span class="pill ok">Feito</span>':'<span class="pill part">Parcial</span>';
    return `<tr><td class="mo">${MESL[m]}</td><td style="width:150px"><input class="cell num" data-plan="${m}" inputmode="decimal" value="${fmtIn(pl)}" aria-label="Planejado ${MESL[m]}" ${hide()?'readonly':''}></td><td class="num">${r?brl(r):'–'}</td><td class="num">${brl(acc)}</td><td class="num">${pct(meta?acc/meta:0)}</td><td>${st}</td></tr>`;}).join('');
  return `<div style="display:flex;flex-direction:column;gap:16px">
  <section class="card">
    <div class="row"><h2>Meta de investimento ${ano}</h2>
      <label class="metaIn" for="metaIn">Objetivo anual <input id="metaIn" inputmode="decimal" value="${fmtIn(meta)}" ${hide()?'readonly':''}></label></div>
    <div class="row" style="align-items:baseline"><span style="font-family:var(--display);font-size:30px">${brl(tot)}</span><span class="note">${!meta?'Defina o objetivo do ano ao lado':p>=1?`Meta batida: ${brl(tot-meta)} acima do objetivo`:`Faltam ${brl(meta-tot)}`}</span></div>
    <div class="prog" role="progressbar" aria-valuenow="${Math.round(p*100)}" aria-valuemin="0" aria-valuemax="100"><div class="fill" style="width:${Math.min(100,p*100)}%"></div></div>
    <div class="note">${pct(p)} da meta. Conta só investimentos marcados como pagos.</div>
  </section>
  <section class="card"><h2>Mês a mês</h2><div class="tbl"><table><thead><tr><th>Mês</th><th class="num">Planejado</th><th class="num">Realizado</th><th class="num">Acumulado</th><th class="num">% da meta</th><th>Situação</th></tr></thead><tbody>${rows}</tbody></table></div></section></div>`;
}

function totPat(Yy,m){let any=false,s=0;Yy.config.bancos.forEach(b=>{const v=(Yy.config.patrimonio[b]||[])[m];if(v!=null&&v!==''){any=true;s+=Number(v);}});return any?s:null;}
function viewPat(){
  const C=S.config,B=C.bancos,T=[...Array(12).keys()].map(m=>totPat(S,m));
  const last=T.reduce((a,v,i)=>v!=null?i:a,-1), first=T.findIndex(v=>v!=null), decAnt=Y[ano-1]?totPat(Y[ano-1],11):null;
  const head=`<tr><th>Banco</th>${MES.map(m=>`<th class="num">${m}</th>`).join('')}<th></th></tr>`;
  const rows=B.map((b,bi)=>`<tr><td style="white-space:nowrap;font-weight:500">${esc(b)}</td>${MES.map((_,m)=>{const v=(C.patrimonio[b]||[])[m];return `<td style="min-width:96px"><input class="cell num" data-bank="${bi}" data-m="${m}" inputmode="decimal" value="${fmtIn(v)}" aria-label="${esc(b)} ${MES[m]}" ${hide()?'readonly':''}></td>`;}).join('')}<td><button class="del" data-delbank="${bi}" title="Remover banco" aria-label="Remover ${esc(b)}">×</button></td></tr>`).join('');
  const totRow=`<tr class="tot"><td>Total</td>${T.map(v=>`<td class="num">${v!=null?brl0(v):'–'}</td>`).join('')}<td></td></tr>`;
  const varRow=`<tr><td style="white-space:nowrap">Variação no mês</td>${T.map((v,m)=>{const p=m?T[m-1]:decAnt;const d=v!=null&&p!=null?v-p:null;return `<td class="num ${d>0?'pos':d<0?'neg':''}">${d!=null?(d>0?'+':'')+brl0(d):'–'}</td>`;}).join('')}<td></td></tr>`;
  const invRow=`<tr><td style="white-space:nowrap">Investido no mês</td>${MES.map((_,m)=>{const v=calc(m).inv;return `<td class="num">${v?brl0(v):'–'}</td>`;}).join('')}<td></td></tr>`;
  const maior=last>=0?B.slice().sort((a,b)=>((C.patrimonio[b]||[])[last]||0)-((C.patrimonio[a]||[])[last]||0))[0]:null;
  const dif=last>=0&&first>=0?T[last]-T[first]:null, SP=seriePat(), dT=SP.length>1?SP[SP.length-1].v-SP[0].v:null;
  return `<div style="display:flex;flex-direction:column;gap:16px">
  <div class="kpis k3">
    <div class="kpi hl"><span class="l">Patrimônio em ${last>=0?MESL[last]:'–'}</span><span class="v">${last>=0?brl(T[last]):'–'}</span><span class="s">soma dos saldos dos bancos</span></div>
    <div class="kpi"><span class="l">Em ${ano}</span><span class="v ${dif<0?'neg':'pos'}">${dif!=null?(dif>=0?'+':'')+brl(dif):'–'}</span><span class="s">${dif!=null&&T[first]?`${pct(dif/T[first])} desde ${MESL[first].toLowerCase()}`:''}</span></div>
    <div class="kpi"><span class="l">Desde o começo</span><span class="v ${dT<0?'neg':'pos'}">${dT!=null?(dT>=0?'+':'')+brl(dT):'–'}</span><span class="s">${dT!=null?`desde ${mesAno(SP[0]).toLowerCase()}`:''}</span></div>
    <div class="kpi"><span class="l">Maior saldo</span><span class="v">${maior?esc(maior):'–'}</span><span class="s">${last>=0?'em '+MESL[last]:''}</span></div>
  </div>
  <section class="card"><div class="row"><h2>Evolução do patrimônio</h2>${SP.length>12?`<div class="seg" role="group" aria-label="Período do gráfico">${[['tudo','Todo o período'],['12','Últimos 12 meses']].map(([k,t])=>`<button type="button" data-patper="${k}" class="${PATPER===k?'on':''}" aria-pressed="${PATPER===k}">${t}</button>`).join('')}</div>`:''}</div>${SP.length?`<div class="note">De ${MESL[SP[0].m].toLowerCase()} de ${SP[0].y} a ${MESL[SP[SP.length-1].m].toLowerCase()} de ${SP[SP.length-1].y}</div>`:''}<div class="chart"><canvas id="cPat" aria-label="Gráfico da evolução do patrimônio"></canvas></div></section>
  <section class="card"><div class="row"><h2>Saldo de cada banco no fim do mês</h2>
    <form id="bankForm" class="metaIn"><input id="bankName" placeholder="Nome do banco" style="width:160px;text-align:left" aria-label="Novo banco"><button class="btn ghost" type="submit">Adicionar banco</button></form></div>
  <div class="tbl"><table><thead>${head}</thead><tbody>${rows}${totRow}${varRow}${invRow}</tbody></table></div>
  <div class="note">Preencha o saldo no último dia de cada mês. Deixe em branco os meses que ainda não fecharam.</div></section></div>`;
}
/* evolução do patrimônio: todos os meses já lançados, de todos os anos */
let PATPER='tudo';
function seriePat(){const l=[];Object.keys(Y).map(Number).sort((a,b)=>a-b).forEach(y=>{for(let m=0;m<12;m++)if(!window.PAT_INI||monthKey(y,m)>=window.PAT_INI)l.push({y,m,v:totPat(Y[y],m)});});
  const a=l.findIndex(x=>x.v!=null);if(a<0)return [];let b=l.length-1;while(l[b].v==null)b--;return l.slice(a,b+1);}
const mesAno=x=>`${MES[x.m]}/${String(x.y).slice(2)}`;
function chartPat(){ const ctx=document.getElementById('cPat'); if(!window.Chart||!ctx) return;
  const T=seriePat(), L=PATPER==='12'?T.slice(-12):T, g=ctx.getContext('2d').createLinearGradient(0,0,0,280), n=L.length;
  const acc=tok('--accent'); g.addColorStop(0,acc+'55'); g.addColorStop(1,acc+'00');
  const o=chartBase(); o.plugins.legend={display:false}; o.plugins.tooltip.callbacks={title:c=>{const x=L[c[0].dataIndex];return `${MESL[x.m]} de ${x.y}`;},label:c=>{const i=c.dataIndex,p=i?L[i-1].v:null,v=c.parsed.y;return hide()?'••••':p==null||v==null?brl(v):[brl(v),`${v-p>=0?'+':''}${brl(v-p)} no mês`];}};
  o.scales.y.beginAtZero=false; o.scales.x.ticks={...o.scales.x.ticks,autoSkip:true,autoSkipPadding:14,maxRotation:0}; o.interaction={mode:'index',intersect:false};
  charts.pat=new Chart(ctx,{type:'line',data:{labels:L.map(mesAno),datasets:[{data:L.map(x=>x.v),spanGaps:true,borderColor:acc,backgroundColor:g,fill:true,tension:.25,borderWidth:2.5,pointRadius:L.map((_,i)=>i===n-1?5:n>30?0:2.5),pointHoverRadius:6,pointBackgroundColor:L.map((_,i)=>i===n-1?tok('--imp'):acc),pointBorderColor:acc}]},options:o});
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-patper]');if(!b)return;PATPER=b.dataset.patper;render();});

function viewAjustes(){
  const s=settings(), on=syncOn(), A=AUTH||{};
  const catEdit=tp=>`<div><div class="note" style="margin-bottom:6px">${tp==='Despesa'?'Categorias de despesa':'Categorias de renda'}</div>
    <div class="tags">${cats(tp).map(c=>`<span class="tag">${esc(c)}${c==='Cartão de crédito'?'':`<button data-rencat="${esc(c)}" data-tipo="${tp}" aria-label="Renomear ${esc(c)}" title="Renomear">${ICO_EDIT_MINI}</button>`}<button data-delcat="${esc(c)}" data-tipo="${tp}" aria-label="Excluir ${esc(c)}" title="Excluir">${ICO_LIXO_MINI}</button></span>`).join('')}</div>
    <form class="metaIn" data-addcat="${tp}" style="margin-top:8px"><input placeholder="Nova categoria" style="width:180px;text-align:left" aria-label="Nova categoria de ${tp}"><button class="btn ghost" type="submit">Adicionar</button></form></div>`;
  return `<div style="display:flex;flex-direction:column;gap:16px">
  <section class="card"><h2>Do seu jeito</h2>
    <div class="form">
      <label for="stNome">Seu nome (aparece na saudação)<input class="field" id="stNome" value="${esc(s.nome)}" placeholder="Ex.: Lucas"></label>
      <label for="stTema">Tema${selApp(`<select class="field" id="stTema">${[['sistema','Igual ao aparelho'],['claro','Claro'],['escuro','Escuro']].map(([k,l])=>`<option value="${k}" ${s.tema===k?'selected':''}>${l}</option>`).join('')}</select>`)}</label>
    </div>
    <div><div class="note" style="margin-bottom:6px">Cor do app</div><div class="swatches">${Object.entries(CORES).map(([k,c])=>`<button class="sw ${s.cor===k?'on':''}" data-cor="${k}" title="${c.nome}" aria-label="${c.nome}" style="background:${c.l[0]}"></button>`).join('')}</div></div>
    <label class="note" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="stOcultar" ${s.ocultar?'checked':''}> Esconder valores ao abrir o app (${noCelular()?'o menu das 3 barrinhas':'o ícone de olho no topo'} faz o mesmo)</label>
  </section>
  <section class="card"><h2>Categorias</h2>${catEdit('Despesa')}${catEdit('Renda')}
    <div class="note">O lápis renomeia a categoria em todos os lançamentos e compras, de todos os meses e anos. Para juntar duas categorias, renomeie uma com o nome da outra. A lixeira só tira a categoria das listas: lançamentos antigos continuam com ela.</div></section>
  <section class="card"><h2>Sua conta</h2>
    <div class="row"><div><b>${esc((PREVIEW?lsGet('previewEmail',''):(AUTH||{}).email)||'')}</b><div class="note">${PREVIEW?'Prévia: nada vai para a nuvem':LAST_SYNC?'Sincronizado entre seus aparelhos. Última vez: '+new Date(LAST_SYNC).toLocaleString('pt-BR'):'Ainda não sincronizou'}</div></div>
      <div class="chips"><button class="btn ghost" data-act="sync">Sincronizar agora</button><button class="btn danger" data-act="sair">Sair</button></div></div>
    <div class="banner hidden" id="confSair"><div id="confSairTxt">Sair da conta? Seus dados continuam guardados na nuvem e voltam quando você entrar de novo. Neste aparelho, eles são apagados.</div>
      <div class="chips" style="margin-top:8px"><button class="btn danger" data-act="sairSim">Sair</button><button class="btn cancela" data-act="sairNao">Cancelar</button></div></div>
  </section>
  <section class="card"><h2>Backup</h2>
    <div class="note">Guarde uma cópia de tudo em um arquivo. Serve também para levar os dados para outro aparelho sem sincronização.</div>
    <div class="chips"><button class="btn ghost" data-act="exportar">Exportar backup</button><button class="btn ghost" data-act="importar">Importar backup</button></div>
  </section>
  <section class="card"><h2>Instalar o app</h2>
    <div class="note">iPhone: no Safari, toque em Compartilhar → "Adicionar à Tela de Início". Android: no Chrome, menu ⋮ → "Instalar app". Computador: no Chrome ou Edge, clique no ícone de instalar na barra de endereço.</div>
    ${deferredPrompt?'<button class="btn" data-act="instalar">Instalar agora</button>':''}
  </section>
  <section class="card"><h2>Apagar dados deste aparelho</h2>
    <div class="note">Remove tudo que está guardado neste aparelho. Se a sincronização estiver ligada, os dados continuam na nuvem e voltam quando você entrar de novo.</div>
    <div><button class="btn danger" data-act="apagar">Apagar dados deste aparelho</button></div>
    <div class="note hidden" id="confApagar">Tem certeza? <button class="btn danger" data-act="apagarSim">Sim, apagar</button> <button class="btn cancela" data-act="apagarNao">Cancelar</button></div>
  </section></div>`;
}

/* ============================================================
   Eventos
   ============================================================ */
function voltarAoTopo(){if(window.scrollY>0)window.scrollTo({top:0,behavior:'smooth'});}
document.getElementById('months').addEventListener('click',e=>{const b=e.target.closest('button[data-m]');if(b){cur=+b.dataset.m;if(tab!=='mes'&&tab!=='cartoes')tab='mes';render();voltarAoTopo();}});
document.getElementById('tabs').addEventListener('click',e=>{const b=e.target.closest('button[data-tab]');if(b){if(b.dataset.tab==='cartoes')CCSEL='';METASEL='';tab=b.dataset.tab;render();voltarAoTopo();}});
(function(){const topo=document.getElementById('topo');if(!topo)return;let on=false;
  /* ao encolher, o topo ganha uma margem embaixo do mesmo tamanho que perdeu: a página não muda de altura e não fica "piscando" em páginas curtas */
  let comp=0; const esp=document.createElement('div'); esp.setAttribute('aria-hidden','true'); esp.style.cssText='height:0;margin-top:0;flex:none'; topo.insertAdjacentElement('afterend',esp);
  const alterna=p=>{const a=topo.offsetHeight;topo.classList.add('sem-anim');topo.classList.toggle('preso',p);const b=topo.offsetHeight;void topo.offsetWidth;topo.classList.remove('sem-anim');comp=p?Math.max(0,comp+a-b):0;esp.style.height=comp+'px';};
  const ver=()=>{const y=window.scrollY,p=on?y>4:y>60;if(p!==on){on=p;alterna(p);}};
  window.addEventListener('scroll',ver,{passive:true});ver();})();
document.getElementById('years').addEventListener('click',e=>{
  const b=e.target.closest('button[data-y]'); if(b){setAno(+b.dataset.y);return;}
  const n=e.target.closest('button[data-novo]'); if(n){const y=+n.dataset.novo;yr(y).keep=true;touch(cfgKey(y));setAno(y);}
});
document.getElementById('tema').addEventListener('click',e=>trocarTema(e.currentTarget));
document.getElementById('eye').addEventListener('click',()=>{setSetting({ocultar:!settings().ocultar});render();});
document.getElementById('fileIn').addEventListener('change',e=>{const f=e.target.files[0];if(f)importar(f);e.target.value='';});

/* ---------- campos de valor: só números, com vírgula para os centavos ---------- */
const ehMoeda=el=>!!el&&el.tagName==='INPUT'&&el.getAttribute('inputmode')==='decimal';
function soMoeda(s){
  s=String(s||'').replace(/[^\d.,]/g,'');                       // tira letras, espaços e símbolos
  const i=s.lastIndexOf(',');
  let int=(i>=0?s.slice(0,i):s).replace(/,/g,'');
  const dec=i>=0?s.slice(i+1).replace(/[.,]/g,'').slice(0,2):null; // no máximo 2 casas de centavos
  int=int.replace(/^0+(?=\d)/,'').slice(0,13);
  return dec===null?int:(int||'0')+','+dec;
}
const fmtMoeda=v=>Number(v).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
const MSG_FALTA={aDesc:'Escreva uma descrição (ex.: Mercado).',cfDesc:'Escreva uma descrição (ex.: Mercado).',aVal:'Digite o valor, só com números (ex.: 18,50).',cfValor:'Digite o valor total, só com números (ex.: 297,00).'};
document.addEventListener('input',e=>{
  const t=e.target; if(t&&t.setCustomValidity) t.setCustomValidity('');
  if(!ehMoeda(t)) return;
  const v=t.value, nv=soMoeda(v); if(v===nv) return;
  const pos=Math.min(soMoeda(v.slice(0,t.selectionStart||v.length)).length,nv.length);
  t.value=nv; try{t.setSelectionRange(pos,pos);}catch(_){}
},true);
document.addEventListener('invalid',e=>{const t=e.target;if(t.validity&&t.validity.valueMissing&&MSG_FALTA[t.id])t.setCustomValidity(MSG_FALTA[t.id]);},true);
document.addEventListener('focusout',e=>{const t=e.target;if(ehMoeda(t)&&!t.readOnly&&['aVal','cfValor','kLimite'].includes(t.id)&&t.value){const n=parseBR(t.value);t.value=n?fmtMoeda(n):'';}},true);
function avisoCampo(el,msg){el.setCustomValidity(msg);el.reportValidity();el.focus();}

document.addEventListener('click',e=>{const l=e.target.closest('label.dt, label.adia');if(!l)return;const i=l.querySelector('input[type=date]');if(i&&e.target!==i&&i.showPicker){try{i.showPicker();e.preventDefault();}catch(_){}}});
const V=document.getElementById('view');
function roscaFoco(el){
  const box=el&&el.closest('.rosca'); if(!box) return;
  const i=el.dataset.fatia, li=box.querySelector(`li[data-fatia="${i}"]`);
  box.classList.toggle('foco',i!=null);
  box.querySelectorAll('[data-fatia]').forEach(x=>x.classList.toggle('on',x.dataset.fatia===i));
  const l=box.querySelector('.rc-l'), v=box.querySelector('.rc-v');
  if(i!=null&&li){l.textContent=li.querySelector('.nm').textContent.replace('▾','').trim()+' · '+li.querySelector('.pc').textContent;v.textContent=li.querySelector('.vl').textContent;}
}
function roscaLimpa(box){if(!box)return;box.classList.remove('foco');box.querySelectorAll('.on').forEach(x=>x.classList.remove('on'));box.querySelector('.rc-l').textContent='Seu gasto real';box.querySelector('.rc-v').textContent=box.dataset.tot;}
document.addEventListener('pointerover',e=>{const f=e.target.closest&&e.target.closest('.rosca [data-fatia]');if(f)roscaFoco(f);});
document.addEventListener('pointerout',e=>{if(e.pointerType!=='mouse')return;const box=e.target.closest&&e.target.closest('.rosca');if(box&&!box.contains(e.relatedTarget))roscaLimpa(box);});
document.addEventListener('click',e=>{const f=e.target.closest&&e.target.closest('.rosca [data-fatia]');if(f){roscaFoco(f);if(f.dataset.fatia!=null){const box=f.closest('.rosca'),g=box.querySelector('li[data-grupo]');if(g&&g.dataset.fatia===f.dataset.fatia)box.classList.toggle('aberto');}return;}document.querySelectorAll('.rosca.foco').forEach(roscaLimpa);}); // no celular: toca para destacar, toca fora para voltar
V.addEventListener('click',e=>{
  const ob=e.target.closest('[data-ord]'); if(ob){const c=ob.dataset.ord; ORDM=ORDM.c===c?{c,d:-ORDM.d}:{c,d:ORD_PADRAO[c]||1}; lsSet('ordMes2',ORDM); render(); const nb=document.querySelector(`[data-ord="${c}"]`); nb&&nb.focus(); return;}
  const fpb=e.target.closest('[data-fp]'); if(fpb){FP=FP===fpb.dataset.fp?null:fpb.dataset.fp;FSTEP=null;render();return;}
  const fst=e.target.closest('[data-fstep]'); if(fst){FSTEP=fst.dataset.fstep||null;render();const r=document.querySelector('.fmenu .fmrow, .fmenu .fmback');r&&r.focus();return;}
  const fse=e.target.closest('[data-fset]'); if(fse){const o=fse.dataset.fset==='mes'?F:FC;o[fse.dataset.k]=fse.dataset.v;FP=null;FSTEP=null;render();return;}
  const ftg=e.target.closest('[data-ftog]'); if(ftg){const o=ftg.dataset.ftog==='mes'?F:FC, k=ftg.dataset.k, v=ftg.dataset.v;
    if(!v) o[k]=''; else {const l=fv(o[k]).filter(x=>x!=='entradas'&&x!=='rendas'); const i=l.indexOf(v); i<0?l.push(v):l.splice(i,1); o[k]=l.join('|');}
    render(); const b=document.querySelector(`.fmenu [data-ftog][data-k="${k}"][data-v="${CSS.escape(v)}"]`); b&&b.focus(); return;}
  if(e.target.closest('[data-fdone]')){FP=null;FSTEP=null;render();return;}
  const fxx=e.target.closest('[data-fx]'); if(fxx){const o=fxx.dataset.fx==='mes'?F:FC;o[fxx.dataset.k]='';render();return;}
  const gb=e.target.closest('[data-graf]'); if(gb){lsSet('grafCat',gb.dataset.graf);render();return;}
  const rb=e.target.closest('[data-reemb]'); if(rb){janelaReembolsos();return;}
  const sv=e.target.closest('[data-sepver]'); if(sv){janelaReembolsos('res');return;}
  const sm=e.target.closest('[data-sepmes]'); if(sm){const [cid,fy,fm]=sm.dataset.sepmes.split('|');janelaSeparadas(cid,+fy,+fm,true);return;}
  const gf=e.target.closest('[data-gofat]'); if(gf){const [fy,fm]=gf.dataset.gofat.split('-').map(Number);ano=fy;S=yr(fy);cur=fm;tab='cartoes';render();return;}
  const g=e.target.closest('[data-goto]'); if(g){tab=g.dataset.goto;render();return;}
  const cor=e.target.closest('[data-cor]'); if(cor){setSetting({cor:cor.dataset.cor});render();return;}
  const rc=e.target.closest('[data-rencat]'); if(rc){janelaRenomearCat(rc.dataset.tipo,rc.dataset.rencat);return;}
  const dc=e.target.closest('[data-delcat]'); if(dc){const tp=dc.dataset.tipo,c=dc.dataset.delcat,n=usoCat(tp,c);
    confirmar({titulo:'Excluir esta categoria?',texto:`A categoria <b>${esc(c)}</b> sai das listas de categorias.`+(n?` Os <b>${n} ${n===1?'lançamento que usa':'lançamentos e compras que usam'}</b> essa categoria não são apagados e continuam com ela.`:' Nenhum lançamento usa essa categoria.')+' Se precisar dela de novo, é só criar com o mesmo nome.',ok:'Excluir'}).then(sim=>{if(!sim)return;
      const s=settings(), ex=Object.assign({},s.catsExtra), oc=Object.assign({},s.catsOcultas);
      if((ex[tp]||[]).includes(c)) ex[tp]=ex[tp].filter(x=>x!==c); else oc[tp]=[...(oc[tp]||[]),c];
      setSetting({catsExtra:ex,catsOcultas:oc}); render(); showBanner(`Categoria "${c}" excluída das listas.`);});
    return;}
  const cs=e.target.closest('[data-ccsel]'); if(cs){CCSEL=cs.dataset.ccsel;FC.cat='';FC.valor='';FC.sit='';render();voltarAoTopo();return;}
  const ek=e.target.closest('[data-editcard]'); if(ek){janelaEditarCartao(ek.dataset.editcard);return;}
  const dk=e.target.closest('[data-delcard]'); if(dk){const id=dk.dataset.delcard,k=CARTOES.find(z=>z.id===id);if(!k)return;let n=0;cadaCompra(x=>{if(x.cartao===id)n++;});
    if(n){confirmar({titulo:'Não dá para excluir este cartão',texto:`O <b>${esc(k.nome)}</b> tem <b>${n} ${n===1?'compra lançada':'compras lançadas'}</b>. Exclua as compras primeiro e depois o cartão. Assim nenhuma fatura fica sem cartão.`,ok:'Entendi',unico:true});return;}
    confirmar({titulo:'Excluir este cartão?',texto:`O cartão <b>${esc(k.nome)}</b> será excluído. Ele não tem compras lançadas.`,ok:'Excluir'}).then(sim=>{if(sim){CARTOES=CARTOES.filter(z=>z.id!==id);touch('cartoes');render();}});return;}
  const db=e.target.closest('[data-delbank]'); if(db){const b=S.config.bancos[+db.dataset.delbank]; S.config.bancos.splice(+db.dataset.delbank,1); delete S.config.patrimonio[b]; touch(cfgKey(ano)); render(); return;}
  const a=e.target.closest('[data-act]'); if(!a) return;
  const act=a.dataset.act;
  if(act==='abrirCard'){CARDFORM=true;render();const n=document.getElementById('kNome');n&&n.focus();return;}
  if(act==='fecharCard'){CARDFORM=false;render();return;}
  if(act==='novoLanc'){janelaNovo();return;}
  if(act==='voz'){janelaVoz(a.dataset.card||'');return;}
  if(act==='novaCompra'){janelaNovaCompra(a.dataset.card);return;}
  if(act==='novoCartao'){janelaEditarCartao(null);return;}
  if(act==='ccVoltar'){CCSEL='';render();voltarAoTopo();return;}
  if(act==='importar'){document.getElementById('fileIn').click();return;}
  if(act==='exportar'){exportar();return;}
  if(act==='zero'){yr(HOJE_ANO).keep=true;touch(cfgKey(HOJE_ANO));setAno(HOJE_ANO);return;}
  if(act==='sair'){document.getElementById('confSair').classList.remove('hidden');return;}
  if(act==='sairNao'){document.getElementById('confSair').classList.add('hidden');return;}
  if(act==='sairSim'){sair(false);return;}
  if(act==='sairForce'){sair(true);return;}
  if(act==='limparF'){F={tipo:'',cat:'',valor:'',sit:''};render();return;}
  if(act==='limparFC'){FC={cartao:'',cat:'',valor:'',sit:''};render();return;}
  if(act==='sync'){sync().then(render);return;}
  if(act==='instalar'&&deferredPrompt){deferredPrompt.prompt();deferredPrompt.userChoice.finally(()=>{deferredPrompt=null;render();});return;}
  if(act==='apagar'){document.getElementById('confApagar').classList.remove('hidden');return;}
  if(act==='apagarNao'){document.getElementById('confApagar').classList.add('hidden');return;}
  if(act==='apagarSim'){DOCS={};saveDocs();lsSet('lastSync',0);hydrate();ano=HOJE_ANO;S=yr(ano);applyLook();render();showBanner('Os dados deste aparelho foram apagados.');return;}
  if(act==='fatpago'){const f=S.cc[cur].faturas,id=a.dataset.card;f[id]=Object.assign({},f[id],{pago:!(f[id]||{}).pago});touch(ccKey(ano,cur));render();return;}
  if(act==='sepcc'){const tr=a.closest('tr[data-cc]');const x=tr&&S.cc[cur].compras.find(z=>z.id===tr.dataset.cc);if(x&&x.total===1){alternaSep(x);touch(ccKey(ano,cur));}render();return;}
  if(act==='guardarreemb'){S.cc[cur].compras.forEach(x=>{if(x.cartao===a.dataset.card&&x.terceiro&&x.recebido&&!x.sep)x.guard=true;});touch(ccKey(ano,cur));render();return;}
  if(act==='tercrec'){const x=S.cc[cur].compras.find(z=>z.id===a.dataset.id);if(x){x.recebido=!x.recebido;touch(ccKey(ano,cur));}render();return;}
  if(act==='editcc'){const tr=a.closest('tr[data-cc]');if(tr)janelaEditarCompra(tr.dataset.cc);return;}
  if(act==='delcc'){const tr=a.closest('tr[data-cc]');const x=tr&&S.cc[cur].compras.find(z=>z.id===tr.dataset.cc);if(!x)return;
    let tot=0,n=0;cadaCompra(z=>{if(z.grupo===x.grupo){tot+=Number(z.valor)||0;n++;}});
    const txt=x.total>1?`A compra <b>${esc(x.desc)}</b> e todas as suas <b>${n} parcelas</b> (${brl(tot)} no total) serão excluídas de todas as faturas.`:`A compra <b>${esc(x.desc)}</b> (${brl(x.valor)}${x.data?', '+fmtData(x.data):''}) será excluída da fatura.`;
    confirmar({titulo:x.total>1?'Excluir esta compra parcelada?':'Excluir esta compra?',texto:txt+' Isso não pode ser desfeito.',ok:'Excluir'}).then(sim=>{if(sim){apagarGrupo(x.grupo);render();}});return;}
  if(act==='difcc'){const v=Number(a.dataset.dif);if(v>0){S.cc[cur].compras.push({id:uid(),grupo:uid(),cartao:a.dataset.card,data:'',desc:'Diferença da fatura',cat:'Outros',valor:v,parcela:1,total:1,terceiro:false,quem:'',recebido:false});touch(ccKey(ano,cur));}render();return;}
  if(act==='verGasto'){janelaGastoReal();return;}
  if(act==='verRenda'){janelaRenda();return;}
  if(act==='verRendaLista'){F={tipo:'Renda|Vale (benefício)',cat:'',valor:'',sit:''};render();const l=document.getElementById('lanc');if(l){const t=l.closest('section')||l, tp=document.querySelector('.topo'), off=(tp?tp.getBoundingClientRect().height:0)+12;window.scrollTo({top:t.getBoundingClientRect().top+scrollY-off,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});}return;}
  if(act==='fatab'){const id=a.dataset.card; if(F.cat) return; FAT_ABERTA.has(id)?FAT_ABERTA.delete(id):FAT_ABERTA.add(id); render(); return;}
  if(act==='copiar'){
    const fixos=prevMonth().filter(ehFixo);
    const ja=new Set(S.months[cur].map(x=>x.desc.toLowerCase())); let nF=0,nA=0;
    fixos.forEach(x=>{
      const desc=x.desc.replace(/(\d+)\/(\d+)/,(s,p,q)=>+p<+q?`${+p+1}/${q}`:s); if(/(\d+)\/(\d+)/.test(x.desc)&&desc===x.desc) return;
      if(ja.has(desc.toLowerCase())) return; ja.add(desc.toLowerCase());
      const d=diaDe(x), it={id:uid(),desc,cat:x.cat,tipo:x.tipo,valor:x.valor,pago:false,fixo:true};
      if(x.meta&&metaDe(x.meta)&&!metaDe(x.meta).concluida) it.meta=x.meta;
      if(d) it.data=isoDe(ano,cur,Math.min(d,diasNoMes(ano,cur)));
      S.months[cur].push(it); nF++;});
    const jaCC=new Set(S.cc[cur].compras.map(x=>x.cartao+'|'+x.desc.toLowerCase()));
    assinPrev().forEach(x=>{ const ch=x.cartao+'|'+x.desc.toLowerCase(); if(jaCC.has(ch)||!CARTOES.some(k=>k.id===x.cartao)) return; jaCC.add(ch);
      S.cc[cur].compras.push({id:uid(),grupo:uid(),cartao:x.cartao,data:maisUmMes(x.data),desc:x.desc,cat:x.cat,valor:x.valor,parcela:1,total:1,terceiro:!!x.terceiro,quem:x.terceiro?(x.quem||''):'',recebido:false,assin:true,...(x.terceiro&&x.rv!=null?{rv:x.rv}:{})}); nA++;});
    if(nF) touch(monthKey(ano,cur)); if(nA) touch(ccKey(ano,cur)); render();
    showBanner(nF||nA?`Copiado de ${cur>0?MESL[cur-1]:'Dezembro'}: ${[nF?`${nF} ${nF===1?'conta fixa':'contas fixas'}`:'',nA?`${nA} ${nA===1?'assinatura':'assinaturas'} do cartão`:''].filter(Boolean).join(' e ')}.`:'Nada novo para copiar: os fixos e as assinaturas já estão neste mês.');
    return;
  }
  const tr=a.closest('tr[data-i]'); if(!tr) return;
  if(act==='pago'){const it=S.months[cur][+tr.dataset.i]; it.pago=!it.pago;}
  if(act==='edit'){janelaEditar(+tr.dataset.i);return;}
  if(act==='del'){const it=S.months[cur][+tr.dataset.i]; if(!it) return; const m=cur, y=ano;
    {const arr0=yr(y).months[m], vin=it.reemb?arr0.find(z=>z.id===it.reemb):null;
    confirmar({titulo:'Excluir este lançamento?',texto:`O lançamento <b>${esc(it.desc)}</b> (${brl(it.valor)}${it.data?', '+fmtData(it.data):''}) será excluído.`+(vin?` O reembolso ligado a ele, <b>${esc(vin.desc)}</b> (${brl(vin.valor)}), também sai.`:'')+' Isso não pode ser desfeito.',ok:'Excluir'})
      .then(sim=>{if(!sim)return;const arr=yr(y).months[m],i=arr.indexOf(it);if(i>=0){arr.splice(i,1);if(vin){const j=arr.indexOf(vin);if(j>=0)arr.splice(j,1);}touch(monthKey(y,m));}render();});}
    return;}
  touch(monthKey(ano,cur)); render();
});
V.addEventListener('change',e=>{
  const t=e.target;
  if(t.id==='aTipo'){document.getElementById('aCat').innerHTML=catOpts(t.value);return;}
  if(t.dataset.fl){F[t.dataset.fl]=t.value;t.blur();render();return;}
  if(t.dataset.fc){FC[t.dataset.fc]=t.value;t.blur();render();return;}
  if(t.id==='aData') return;
  if(t.id==='stNome'){setSetting({nome:t.value.trim()});t.blur();render();return;}
  if(t.id==='stTema'){setSetting({tema:t.value});t.blur();render();return;}
  if(t.id==='stOcultar'){setSetting({ocultar:t.checked});render();return;}
  if(t.closest('#ccForm')){previewCompra();return;}
  if(t.dataset.cardsep!=null){const k=CARTOES.find(z=>z.id===t.dataset.cardsep);if(k){k.separa=t.checked;touch('cartoes');}render();return;}
  if(t.closest('#cardForm')) return;
  if(t.dataset.cardlim!=null){const k=CARTOES.find(z=>z.id===t.dataset.cardlim);if(k){k.limite=t.value.trim()===''?null:parseBR(t.value);touch('cartoes');}t.blur();render();return;}
  if(t.dataset.banco!=null){const f=S.cc[cur].faturas,id=t.dataset.banco;f[id]=Object.assign({},f[id],{banco:t.value.trim()===''?null:parseBR(t.value)});touch(ccKey(ano,cur));t.blur();render();return;}
  const trc=t.closest('tr[data-cc]'); if(trc&&t.dataset.ccf){const x=S.cc[cur].compras.find(z=>z.id===trc.dataset.cc); if(!x) return;
    if(t.dataset.ccf==='valor'){const nv=parseBR(t.value);if(!(nv>0)){showBanner('O valor precisa ser um número maior que zero. O valor anterior foi mantido.',true);t.blur();render();return;}x.valor=nv;touch(ccKey(ano,cur));}
    else if(t.dataset.ccf==='desc'&&!t.value.trim()){showBanner('A descrição não pode ficar vazia. A anterior foi mantida.',true);t.blur();render();return;}
    else{const fld=t.dataset.ccf,val=t.value,g=x.grupo,keys=new Set();cadaCompra((z,y,m)=>{if(z.grupo===g){z[fld]=val;keys.add(ccKey(y,m));}});keys.forEach(touch);}
    t.blur();render();return;}
  if(/^sb/.test(t.id)||t.id==='aDesc'||t.id==='aVal'||t.id==='aCat'||t.id==='aPago'||t.id==='bankName'||t.closest('[data-addcat]')) return;
  if(t.id==='metaIn'){S.config.meta=parseBR(t.value);touch(cfgKey(ano));t.blur();render();return;}
  if(t.dataset.plan!=null){S.config.plan[+t.dataset.plan]=parseBR(t.value);touch(cfgKey(ano));t.blur();render();return;}
  if(t.dataset.bank!=null){const b=S.config.bancos[+t.dataset.bank];const arr=S.config.patrimonio[b]=(S.config.patrimonio[b]||Array(12).fill(null));
    arr[+t.dataset.m]=t.value.trim()===''?null:parseBR(t.value);touch(cfgKey(ano));t.blur();render();return;}
  const tr=t.closest('tr[data-i]'); if(!tr||!t.dataset.f) return;
  const it=S.months[cur][+tr.dataset.i], fld=t.dataset.f;
  if(fld==='valor'&&!(parseBR(t.value)>0)){showBanner('O valor precisa ser um número maior que zero. O valor anterior foi mantido.',true);t.blur();render();return;}
  if(fld==='desc'&&!t.value.trim()){showBanner('A descrição não pode ficar vazia. A anterior foi mantida.',true);t.blur();render();return;}
  if(fld==='data'){ if(!t.value) delete it.data;
    else if(t.value.slice(0,7)===`${ano}-${pad(cur)}`) it.data=t.value;
    else {showBanner(`Escolha um dia de ${MESL[cur]}. Para lançar em outro mês, abra esse mês na barra de meses.`,true);t.blur();render();return;} }
  else if(fld==='valor') it.valor=parseBR(t.value);
  else if(fld==='tipo'){it.tipo=t.value; if(!cats(it.tipo).includes(it.cat)) it.cat=cats(it.tipo)[0]||'Outros';}
  else it[fld]=t.value;
  touch(monthKey(ano,cur)); t.blur(); render();
});
V.addEventListener('input',e=>{if(e.target.closest('#ccForm'))previewCompra();});
V.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('input.cell'))e.target.blur();});
V.addEventListener('submit',e=>{
  e.preventDefault(); const fm=e.target;
  if(fm.id==='addForm'){
    const dEl=document.getElementById('aDesc'), vEl=document.getElementById('aVal'), d=dEl.value.trim(), v=parseBR(vEl.value);
    if(!d){avisoCampo(dEl,MSG_FALTA.aDesc);return;}
    if(!(v>0)){avisoCampo(vEl,'Digite um valor maior que zero, só com números (ex.: 18,50).');return;}
    S.months[cur].push({id:uid(),data:(v=>v&&v.slice(0,7)===`${ano}-${pad(cur)}`?v:isoDe(ano,cur,diaPadrao()))(document.getElementById('aData').value),desc:d,tipo:document.getElementById('aTipo').value,cat:document.getElementById('aCat').value,valor:v,pago:document.getElementById('aPago').checked});
    yr(ano).keep=true; touch(monthKey(ano,cur)); document.activeElement&&document.activeElement.blur(); render();
    setTimeout(()=>{const x=document.getElementById('aDesc');x&&x.focus();},0); return;
  }
  if(fm.id==='ccForm'){
    const desc=document.getElementById('cfDesc').value.trim(), valor=parseBR(document.getElementById('cfValor').value), data=document.getElementById('cfData').value;
    if(!desc){avisoCampo(document.getElementById('cfDesc'),MSG_FALTA.cfDesc);return;}
    if(!(valor>0)){avisoCampo(document.getElementById('cfValor'),'Digite um valor maior que zero, só com números (ex.: 297,00).');return;}
    if(!data){avisoCampo(document.getElementById('cfData'),'Escolha a data da compra.');return;}
    const quem=document.getElementById('cfQuem').value.trim();
    const f=addCompra({cartao:document.getElementById('cfCartao').value,data,desc,cat:document.getElementById('cfCat').value,valor,n:+document.getElementById('cfParc').value||1,terceiro:!!quem,quem,sep:!!(document.getElementById('cfSep')||{}).checked});
    document.activeElement&&document.activeElement.blur(); render();
    setTimeout(()=>{const p=document.getElementById('cfPrev');if(p&&f)p.innerHTML=`<b>Lançada na fatura de ${MESL[f.m]}/${f.y}.</b>${f.y!==ano||f.m!==cur?` Para ver, escolha ${MES[f.m]}${f.y!==ano?' de '+f.y:''} na barra de meses.`:''}`;const d=document.getElementById('cfDesc');d&&d.focus();},0); return;
  }
  if(fm.id==='cardForm'){
    const nome=document.getElementById('kNome').value.trim(), fecha=Math.min(31,Math.max(1,+document.getElementById('kFecha').value||0)), vence=Math.min(31,Math.max(1,+document.getElementById('kVence').value||0));
    if(!nome||!fecha||!vence) return;
    if(CARTOES.some(k=>k.nome.toLowerCase()===nome.toLowerCase())){document.getElementById('cardMsg').textContent='Já existe um cartão com esse nome.';return;}
    const limite=parseBR(document.getElementById('kLimite').value)||null;
    const novoId=uid(); CCSEL=novoId;
    CARTOES.push({id:novoId,nome,fecha,vence,limite,cor:corEscolhida(fm,'kCor')||'roxo',...(document.getElementById('kSep').checked?{separa:true}:{})}); touch('cartoes'); CARDFORM=false; document.activeElement&&document.activeElement.blur(); render(); return;
  }
  if(fm.id==='bankForm'){const n=document.getElementById('bankName').value.trim(); if(!n||S.config.bancos.includes(n)) return;
    S.config.bancos.push(n); S.config.patrimonio[n]=Array(12).fill(null); touch(cfgKey(ano)); document.activeElement.blur(); render(); return;}
  if(fm.dataset.addcat){const tp=fm.dataset.addcat, n=fm.querySelector('input').value.trim(); if(!n) return;
    const s=settings(), ex=Object.assign({},s.catsExtra), oc=Object.assign({},s.catsOcultas);
    if((oc[tp]||[]).includes(n)) oc[tp]=oc[tp].filter(x=>x!==n); else if(!cats(tp).includes(n)) ex[tp]=[...(ex[tp]||[]),n];
    setSetting({catsExtra:ex,catsOcultas:oc}); document.activeElement.blur(); render(); return;}
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>{applyLook();render();});

/* ---------- instalação e modo offline ---------- */
let deferredPrompt=null;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredPrompt=e;if(tab==='ajustes')render();});
if(!PREVIEW&&!TESTE&&'serviceWorker' in navigator){ window.addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{})); }

/* ============================================================
   Navegação do celular (até 899px): barra flutuante, botão +, topo com o mês
   e janela única de lançamento. No computador continua tudo como antes.
   ============================================================ */
const noCelular=()=>matchMedia('(max-width:899px)').matches;
const $n=id=>document.getElementById(id);
const TITULOS={mes:'Mês',cartoes:'Cartões',ano:'Ano',metas:'Metas',pat:'Patrimônio',ajustes:'Ajustes'};
const svgN=d=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const N_MENU=svgN('<path d="M4 7h16M4 12h16M4 17h16"/>');
const icoAba=t=>document.querySelector(`#tabs [data-tab="${t}"] svg`).outerHTML.replace('class="tab-ico"','');
const irPara=t=>document.querySelector(`#tabs [data-tab="${t}"]`).click();

const btBarra=t=>`<button type="button" data-ir="${t}" aria-label="${TITULOS[t]}" title="${TITULOS[t]}">${icoAba(t)}</button>`;
if($n('barra')) $n('barra').innerHTML=['mes','cartoes','pat','metas'].map(btBarra).join('')+`<button type="button" data-menu-mais aria-label="Mais telas" title="Mais">${N_MENU}</button>`;

function folha(titulo,ops){
  const ant=document.activeElement,w=document.createElement('div');w.className='modal-fundo';
  w.innerHTML=`<div class="modal modal-lista folha" role="dialog" aria-modal="true" aria-label="${titulo}"><div class="sj-top"><h2>${titulo}</h2><button type="button" class="sj-x" data-x aria-label="Fechar">×</button></div>${ops.map((o,i)=>`<button type="button" class="op" data-o="${i}"><i>${o.i}</i><span>${o.t}<small>${o.s}</small></span></button>`).join('')}</div>`;
  const fim=()=>{document.removeEventListener('keydown',k);w.remove();ant&&ant.isConnected&&ant.focus();}, k=e=>{if(e.key==='Escape')fim();};
  w.addEventListener('click',e=>{const o=e.target.closest('[data-o]');if(o){fim();ops[+o.dataset.o].f();}else if(e.target===w||e.target.closest('[data-x]'))fim();});
  document.addEventListener('keydown',k);document.body.appendChild(w);w.querySelector('.op').focus({focusVisible:false});
}
/* ---------- uma janela só: o + abre o lançamento e a pessoa escolhe conta/dinheiro ou um dos cartões ----------
   As janelas janelaNovo e janelaNovaCompra continuam valendo (com todas as regras delas). Aqui elas ganham o mesmo seletor no topo,
   e trocar a escolha leva junto o que já foi preenchido. */
const abreConta=janelaNovo, abreCartao=janelaNovaCompra;
const ICO_CARTEIRA=svgN('<path d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h11M16 13.5h.01"/>');
let MEM={};
janelaNovo=function(){MEM={};montaJanela('');};
janelaNovaCompra=function(id){if(!CARTOES.length)return;MEM={};montaJanela(id||CCSEL||CARTOES[0].id);};
function menuNovo(){ janelaNovo(); }   // sempre começa em Conta / dinheiro
/* nome com o desenho ao lado: carteira para a conta, cartãozinho colorido para cada cartão */
function ondeRot(id){const k=CARTOES.find(z=>z.id===id);if(!k)return `<span class="onde-op"><b>${ICO_CARTEIRA}</b>Conta / dinheiro</span>`;const [,,c1,c2]=corCartao(k);return `<span class="onde-op"><i style="--c1:${c1};--c2:${c2}"></i>${esc(k.nome)}</span>`;}
function guardar(w,cartao){
  const v=i=>{const e=w.querySelector('#'+i);return e?(e.type==='checkbox'?e.checked:e.value):'';}, p=cartao?'nc':'n';
  Object.assign(MEM,{desc:v(p+'Desc'),val:v(p+'Val'),cat:v(p+'Cat'),req:v(p+'Req'),quem:v(cartao?'ncQuem':'nRQuem'),rval:v(p+'RVal'),mais:v(p+'Mais')});
  const d=v(p+'Data'); if(d!==w.dataset.dataIni)MEM.data=d;
  if(cartao)MEM.parc=v('ncParc');
}
function montaJanela(card,troca){
  if(card)abreCartao(card);else abreConta();
  const w=[...document.querySelectorAll('.modal-fundo')].pop(), q=i=>w.querySelector('#'+i), p=card?'nc':'n';
  const muda=(id,v)=>{const e=q(id);if(e.type==='checkbox')e.checked=v;else e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}));};
  w.classList.add('unica'); if(troca)w.style.animation='none';
  w.dataset.dataIni=q(p+'Data').value;
  w.querySelector('h2').textContent='Adicionar lançamento';
  w.querySelector('[type=submit]').textContent='Adicionar';
  w.querySelector('.sj-x').insertAdjacentHTML('beforebegin',`<button type="button" class="falar" data-falar>${ICO_MIC}Falar</button>`);
  if(CARTOES.length) w.querySelector('.ed-grid').insertAdjacentHTML('afterbegin',`<div class="ed-full ed-lab onde">Conta ou cartão<div class="catpick" data-kind="onde"><input type="hidden" id="nOnde" value="${esc(card)}">
    <button type="button" class="field cp-btn" aria-haspopup="listbox" aria-expanded="false"><span class="cp-txt">${ondeRot(card)}</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
    <div class="cp-menu" role="listbox" hidden></div></div></div>`);
  const onde=w.querySelector('.onde');   // sem cartão cadastrado, o seletor nem aparece
  if(card){ w.querySelector('[name=ncCartao]').closest('.ed-lab').hidden=true; q('ncPrev').classList.add('ondeinfo'); onde.after(q('ncPrev')); }
  else if(onde){
    onde.insertAdjacentHTML('afterend','<div class="note ed-full" id="nInfo" hidden>Os cartões só valem para despesas.</div>');
    const info=()=>{const t=q('nTipo').value, so=!!t&&t!=='Despesa'; onde.querySelector('.cp-btn').disabled=so; q('nInfo').hidden=!so;};
    q('nTipo').addEventListener('change',info);
  }
  if(troca){
    if(!card)cpEscolher(q('nTipo').closest('.catpick'),'Despesa');
    q(p+'Desc').value=MEM.desc; q(p+'Val').value=MEM.val;
    if(MEM.data&&(card||(MEM.data>=limMes().min&&MEM.data<=limMes().max)))q(p+'Data').value=MEM.data;
    if(MEM.cat)setCatPick(p+'Cat','Despesa',MEM.cat,true);
    if(MEM.req){muda(p+'Req',true);q(card?'ncQuem':'nRQuem').value=MEM.quem;q(p+'RVal').value=MEM.rval;}
    if(card&&MEM.parc)q('ncParc').value=MEM.parc;
    q(p+'Mais').checked=!!MEM.mais;
    q(p+'Val').dispatchEvent(new Event('input',{bubbles:true}));
    onde.querySelector('.cp-btn').focus();
  } else if(matchMedia('(pointer:coarse)').matches) document.activeElement.blur();   // no celular, o teclado não cobre a escolha
  if(onde) onde.addEventListener('change',e=>{
    e.stopPropagation(); const novo=e.target.value; if(novo===card)return;
    if(card&&novo){card=novo;const r=[...w.querySelectorAll('[name=ncCartao]')].find(x=>x.value===novo);r.checked=true;r.dispatchEvent(new Event('change',{bubbles:true}));return;}
    guardar(w,!!card); w.querySelector('.sj-x').click(); montaJanela(novo,true);
  });
  w.querySelector('[data-falar]').addEventListener('click',()=>{w.querySelector('.sj-x').click();janelaVoz(card||undefined);});
}
/* logo do app desenhada em vetor: quadrado arredondado, três barras e a folhinha */
function pdfLogo(x,y,t){
  const k=t/100, p=(a,b)=>`${(x+a*k).toFixed(2)} ${(y+b*k).toFixed(2)}`, R=(a,b,w,h,r)=>{const q=r*.45;return `${p(a+r,b)} m ${p(a+w-r,b)} l ${p(a+w-q,b)} ${p(a+w,b+q)} ${p(a+w,b+r)} c ${p(a+w,b+h-r)} l ${p(a+w,b+h-q)} ${p(a+w-q,b+h)} ${p(a+w-r,b+h)} c ${p(a+r,b+h)} l ${p(a+q,b+h)} ${p(a,b+h-q)} ${p(a,b+h-r)} c ${p(a,b+r)} l ${p(a,b+q)} ${p(a+q,b)} ${p(a+r,b)} c f\n`;};
  return `0.35 0.56 0.47 rg ${R(-3,-3,106,106,25)}0.09 0.26 0.2 rg ${R(0,0,100,100,23)}0.72 0.87 0.8 rg ${R(23,25,13,15,3)}0.85 0.94 0.9 rg ${R(43,25,13,26,3)}1 1 1 rg ${R(63,25,13,38,3)}0.72 0.87 0.8 rg ${R(20,18,60,3.4,1.5)}`
    +`0.55 0.8 0.66 RG ${(2.6*k).toFixed(2)} w ${p(69.5,63)} m ${p(69.5,74)} l S\n0.55 0.8 0.66 rg ${p(69.5,73)} m ${p(66,82)} ${p(60,83)} ${p(55,82)} c ${p(57,75)} ${p(62,72)} ${p(69.5,73)} c f\n1 0.76 0.24 rg ${p(69.5,74)} m ${p(71,84)} ${p(78,88)} ${p(86,87)} c ${p(85,79)} ${p(79,73)} ${p(69.5,74)} c f\n`;
}
/* ===== Relatório em PDF: partes do mês (ou tudo) com o mesmo visual ===== */
function entregarPdf(bytes,nome,texto){
  const nomeArq=nome.replace(/[\\/:*?"<>|]/g,''), arq=new File([bytes],nomeArq,{type:'application/pdf'});
  const baixar=()=>{const u=URL.createObjectURL(arq),a=document.createElement('a');a.href=u;a.download=nomeArq;a.rel='noopener';a.style.display='none';document.body.appendChild(a);a.click();setTimeout(()=>{a.remove();URL.revokeObjectURL(u);},30000);showBanner(`PDF "${nomeArq}" baixado.`);};
  if(matchMedia('(pointer:coarse)').matches&&navigator.canShare&&navigator.canShare({files:[arq]})) navigator.share({files:[arq],title:nomeArq,text:texto}).catch(e=>{if(e&&e.name!=='AbortError')baixar();});
  else baixar();
}
function pdfRelatorio(y,m,so){   // so: 'reembolsos' = só essa parte; vazio = relatório completo
  const Yy=yr(y), cx=calc(m,Yy), R=rendaItens(y,m), G=gastoRealItens(y,m), RB=itensReembolso(y,m), mesTxt=`${MESL[m]} de ${y}`, nome=relNome(), cs=!!(REL&&REL.casal), qm=x=>REL&&x?REL.dono(x):'';
  const h=new Date(), hj=`${pad2(h.getDate())}/${pad2(h.getMonth()+1)}/${h.getFullYear()}`, soma=(a,f)=>a.reduce((s,x)=>s+(Number(f(x))||0),0);
  const V=n=>(n<-0.004?'- ':'')+'R$ '+Math.abs(Number(n)).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
  const CZ='0.45 0.5 0.47', SV='0.3 0.36 0.33', VD='0.122 0.373 0.275', OK='0.1 0.5 0.32', AM='0.62 0.42 0.05', VM='0.7 0.15 0.12', OURO='1 0.76 0.24';
  const pags=[]; let c='', yy=0;
  const T=(x,y0,t,tam,neg,cor)=>{c+=`BT ${cor||'0.08 0.14 0.11'} rg /${neg?'F2':'F1'} ${tam} Tf ${x.toFixed(1)} ${y0.toFixed(1)} Td (${pdfEsc(t)}) Tj ET\n`;};
  const TD=(xd,y0,t,tam,neg,cor)=>T(xd-pdfTxtW(t,tam,neg),y0,t,tam,neg,cor);
  const L=y0=>{c+=`0.85 0.88 0.86 RG 0.6 w 40 ${y0.toFixed(1)} m 555 ${y0.toFixed(1)} l S\n`;};
  const RET=(x,y0,w,hh,cor)=>{c+=`${cor} rg ${x.toFixed(1)} ${y0.toFixed(1)} ${w.toFixed(1)} ${hh} re f\n`;};
  const sub=(so?'Reembolsos do mês':'Relatório completo')+(REL?' · '+REL.txt:'');
  const cabec=()=>{c='';
    if(!pags.length){RET(0,762,595,80,VD);RET(0,759,595,3,OURO);c+=pdfLogo(40,783,38);T(90,808,'Meu Bolso',20,true,'1 1 1');T(90,788,sub,11,false,'0.85 0.93 0.89');TD(555,808,hj,10,false,'0.85 0.93 0.89');yy=730;}
    else{RET(0,806,595,36,VD);RET(0,804,595,2,OURO);c+=pdfLogo(40,813,22);T(70,820,'Meu Bolso',12,true,'1 1 1');TD(555,820,`${sub} · ${mesTxt}`,9.5,false,'0.85 0.93 0.89');yy=778;}};
  const fecha=()=>{c+='0.85 0.88 0.86 RG 0.6 w 40 52 m 555 52 l S\n';T(40,38,'Gerado pelo app Meu Bolso',8.5,false,CZ);TD(555,38,`Página ${pags.length+1}`,8.5,false,CZ);pags.push(c);};
  const cabe=alt=>{if(yy-alt<66){fecha();cabec();return true;}return false;};
  const titulo=(t,v,nota)=>{cabe(110);yy-=14;RET(40,yy-3,4,16,OURO);T(52,yy,t,14,true,VD);if(v!=null)TD(547,yy,v,13,true,VD);yy-=nota?15:12;if(nota){T(52,yy,pdfCorta(nota,9.5,495),9.5,false,SV);yy-=14;}L(yy);yy-=18;};
  const vazio=t=>{T(48,yy,t,10,false,CZ);yy-=22;};
  const grupo=(t,v,dir)=>{cabe(62);RET(40,yy-7,515,22,'0.93 0.96 0.94');T(48,yy,pdfCorta(t,10,280,true),10,true);if(dir)TD(440,yy,dir[0],9.5,false,dir[1]);TD(547,yy,v,10,true);yy-=26;};
  const linha=(t,s,v,st,cor,s2)=>{cabe(s2?43:32);T(48,yy,pdfCorta(t,10,st?300:380,true),10,true);if(s)T(48,yy-12,pdfCorta(s,8.5,st?300:380),8.5,false,CZ);if(s2){T(48,yy-23,pdfCorta(s2,8.5,380),8.5,false,SV);}if(st)TD(440,yy,st,9.5,false,cor);TD(547,yy,v,10.5,true);if(s2)yy-=11;L(yy-19);yy-=32;};
  const sit=(ok,e)=>[ok?(e?'Recebido':'Pago'):(e?'A receber':'A pagar'),ok?OK:AM];
  const dt=x=>x.data?fmtData(x.data):'', junta=(...a)=>a.filter(Boolean).join(' · ');
  const quadros=l=>{l.forEach(([t,v,n,cor],i)=>{const x=40+(i%3)*173, y0=yy-Math.floor(i/3)*62;RET(x,y0-44,169,54,i===0?'0.88 0.94 0.91':'0.95 0.97 0.96');T(x+10,y0-5,t,9.5,false,SV);T(x+10,y0-22,v,14,true,cor||(i===0?VD:undefined));if(n)T(x+10,y0-36,pdfCorta(n,8,150),8,false,CZ);});yy-=Math.ceil(l.length/3)*62+4;};
  const reembolsos=()=>{
    const p={};RB.forEach(x=>{(p[x.pessoa||'Sem nome']=p[x.pessoa||'Sem nome']||[]).push(x);});
    const falta=soma(RB.filter(x=>!x.recebido),x=>x.valor);
    titulo('Reembolsos',V(soma(RB,x=>x.valor)),RB.length?`Já recebido ${V(soma(RB,x=>x.valor)-falta)} · a receber ${V(falta)}`:'');
    if(!RB.length)vazio('Nenhum reembolso neste mês.');
    Object.entries(p).sort((a,b)=>soma(b[1],x=>x.valor)-soma(a[1],x=>x.valor)).forEach(([q,l])=>{const f=soma(l.filter(x=>!x.recebido),x=>x.valor);grupo(q,V(soma(l,x=>x.valor)),f>0.004?[`Falta ${V(f)}`,AM]:['Tudo recebido',OK]);l.forEach(x=>{if(cabe(34))grupo(q+' (continuação)','');linha(x.desc,junta(dt(x),x.orig0,x.parte?`parte de ${V(x.parte)}`:'',qm(x.ref)),V(x.valor),...sit(x.recebido,true));});yy-=4;});
  };
  cabec();
  T(40,yy,so?`Reembolsos – ${mesTxt}`:`Relatório de ${mesTxt}`,18,true);yy-=20;
  T(40,yy,so?`O que cada pessoa tem a devolver${nome?' a '+nome:''} neste mês.`:`${nome?nome+', este':'Este'} é o resumo do ${cs?'mês de vocês':'seu mês'}, seguido de todos os lançamentos.`,10.5,false,SV);yy-=22;
  if(so){reembolsos();fecha();entregarPdf(pdfMontar(pags),`Reembolsos - ${MESL[m]} ${y}${relArq()}.pdf`,`Reembolsos – ${mesTxt}.`);return pags.length;}

  /* 1. resumo */
  const sua=soma(G.itens,x=>x.sua)-soma(G.soltos,x=>x.valor), z=(()=>{const a=ano,b=S;ano=y;S=Yy;try{return saldoMes(m);}finally{ano=a;S=b;}})();
  yy-=8;
  quadros([REL&&REL.saldo?[REL.saldo.t,V(REL.saldo.v),Math.abs(REL.saldo.antes)>0.004?`${REL.saldo.antes>0?'inclui':'já desconta'} ${V(Math.abs(REL.saldo.antes))} que ${REL.saldo.antes>0?'veio':'faltou'} de antes`:'só o que já foi pago ou recebido',REL.saldo.v<0?VM:VD]:['Saldo do mês até agora',V(z.saldo),'só o que já foi pago ou recebido',z.saldo<0?VM:VD],['Renda',V(R.tot),R.vale?`inclui ${V(R.vale)} em vale`:'em dinheiro'],['Gasto real',V(sua),'despesas menos reembolsos'],
    ['Investido',V(cx.inv),`${pct(cx.taxa)} da renda em dinheiro`],REL&&REL.enviado!=null?['Enviado para a casa',V(REL.enviado),'para a conta conjunta']:['Sobra do mês',V(cx.sobra),'entradas - despesas - investimentos',cx.sobra<0?VM:OK],['Ainda a pagar'+(REL&&REL.aPagar!=null?' pela sua conta':''),V(REL&&REL.aPagar!=null?REL.aPagar:z.vaiSair),z.vaiEntrar>0.004?`${V(z.vaiEntrar)} ainda a receber`:'tudo recebido']]);
  if(REL&&REL.secoes)REL.secoes({titulo,linha,grupo,cabe,T,TD,RET,V,L,desce:n=>{yy-=n;},y:()=>yy});
  /* 2. categorias */
  const cat={};G.itens.forEach(x=>{if(x.sua>0.004)cat[x.cat||'Sem categoria']=(cat[x.cat||'Sem categoria']||0)+x.sua;});
  const cl=Object.entries(cat).sort((a,b)=>b[1]-a[1]), tc=soma(cl,x=>x[1]);
  titulo(cs?'Para onde foi o dinheiro de vocês':'Para onde foi o seu dinheiro',null,cs?'O gasto real por categoria, já sem os reembolsos.':'Seu gasto real por categoria, já sem os reembolsos.');
  if(!cl.length)vazio('Sem despesas neste mês.');
  cl.forEach(([k,v])=>{cabe(22);T(48,yy,pdfCorta(k,10,150),10);RET(205,yy-1,220,9,'0.91 0.94 0.92');RET(205,yy-1,Math.max(2,220*v/cl[0][1]),9,VD);TD(465,yy,pct(v/tc),9.5,false,SV);TD(547,yy,V(v),10,true);yy-=20;});
  /* 3. renda e outras entradas */
  titulo('Renda',V(R.tot),R.falta>0.004?`Já recebido ${V(R.rec)} · a receber ${V(R.falta)}`:'');
  if(!R.it.length)vazio('Nenhuma renda lançada neste mês.');
  R.it.forEach(x=>linha(x.desc,junta(x.cat,dt(x),x.vale?'vale, fora do saldo':'',qm(x.ref)),V(x.valor),...sit(x.pago,true)));
  const tr=Yy.months[m].filter(x=>x.tipo==='Transferência');
  if(tr.length){titulo('Transferências',V(soma(tr,x=>x.valor)),'Dinheiro que entrou, mas não é renda.');tr.forEach(x=>linha(x.desc,junta(x.cat,dt(x),qm(x)),V(x.valor),...sit(x.pago,true)));}
  /* 4. gasto real */
  titulo('Gasto real',V(sua),`Despesas ${V(soma(G.itens,x=>x.valor))} · devolvem a ${cs?'vocês':'você'} ${V(soma(G.itens,x=>x.dev)+soma(G.soltos,x=>x.valor))}`);
  if(!G.itens.length)vazio('Nenhuma despesa neste mês.');
  G.itens.slice().sort((a,b)=>b.sua-a.sua).forEach(x=>linha(x.desc,junta(x.cat,REL?x.orig.replace('Lançamento do mês · ',''):x.orig,qm(x.ref)),V(x.sua),...sit(x.pago),x.dev>0.004?`${V(x.valor)} menos ${V(x.dev)}${x.quem?' que '+x.quem+' devolve':' de reembolso'}`:''));
  G.soltos.forEach(x=>linha(x.desc,'Reembolso sem despesa ligada, descontado do total',V(-x.valor)));
  /* 5. investimentos */
  const iv=Yy.months[m].filter(x=>x.tipo==='Investimento');
  if(iv.length){titulo('Investimentos',V(soma(iv,x=>x.valor)));iv.forEach(x=>linha(x.desc,junta(x.cat,dt(x),qm(x)),V(x.valor),...sit(x.pago)));}
  /* 6. cartões */
  const fs=faturasDoMes(Yy,m);
  if(fs.length){titulo('Cartões de crédito',V(soma(fs,f=>f.total)),`As compras já contam no gasto real (as com dinheiro separado, no mês em que ${cs?'vocês separaram':'você separou'}).`);
    fs.forEach(f=>{const k=CARTOES.find(q=>q.id===f.id);const nf=`Fatura ${nomeCartao(f.id)}`;grupo(`${nf}${k?` · vence ${pad2(Math.min(k.vence,diasNoMes(y,m)))}/${pad(m)}`:''}`,V(f.total),sit(f.pago));
      if(f.sep>0.004){T(48,yy,`Dinheiro já separado: ${V(f.sep)}${f.total-f.sep>0.004?` · falta separar ${V(f.total-f.sep)}`:''}`,9.5,false,VD);yy-=20;}
      Yy.cc[m].compras.filter(x=>x.cartao===f.id).sort((a,b)=>(a.data||'').localeCompare(b.data||'')).forEach(x=>{if(cabe(34))grupo(nf+' (continuação)','');linha(x.desc+(x.total>1?` ${x.parcela}/${x.total}`:''),junta(dt(x),x.cat,qm(x),x.assin?'assinatura':'',x.sep?'dinheiro separado':'',x.terceiro?`${x.quem||'outra pessoa'} devolve ${V(vReemb(x))}`:''),V(x.valor));});yy-=4;});}
  /* 7. reembolsos */
  if(RB.length)reembolsos();
  /* 8. pendências */
  const pd=Yy.months[m].filter(x=>!x.pago&&x.tipo!=='Entre contas').map(x=>({d:x.desc,q:qm(x),dt:x.data||'',v:x.valor,e:x.tipo!=='Despesa'&&x.tipo!=='Investimento'})).concat(fs.filter(f=>!f.pago).map(f=>{const k=CARTOES.find(q=>q.id===f.id);return {d:'Fatura '+nomeCartao(f.id),dt:k?isoDe(y,m,Math.min(k.vence,diasNoMes(y,m))):'',v:f.total,e:false};})).concat(RB.filter(x=>x.fonte==='cc'&&!x.recebido).map(x=>({d:`${x.pessoa} devolve: ${x.desc}`,dt:x.data,v:x.valor,e:true}))).sort((a,b)=>a.dt.localeCompare(b.dt));
  titulo('O que falta resolver',null,pd.length?`${pd.length} ${pd.length===1?'item':'itens'} a pagar ou a receber`:'');
  if(!pd.length)vazio('Tudo pago e recebido neste mês.');
  pd.forEach(x=>linha(x.d,junta(x.dt?fmtData(x.dt):'sem data',x.q),V(x.v),...sit(false,x.e)));
  /* 9. metas e patrimônio */
  const meta=Number(Yy.config.meta)||0;
  if(meta){const feito=soma([...Array(m+1).keys()],i=>calc(i,Yy).invPago), p=feito/meta;titulo(`Meta de investimento de ${y}`,pct(p),`${V(feito)} de ${V(meta)} até ${MESL[m].toLowerCase()}`);RET(48,yy-2,499,12,'0.91 0.94 0.92');RET(48,yy-2,Math.max(2,499*Math.min(1,p)),12,VD);yy-=26;}
  const bc=Yy.config.bancos.map(b=>[b,(Yy.config.patrimonio[b]||[])[m]]).filter(x=>x[1]!=null&&x[1]!=='');
  if(bc.length){titulo('Patrimônio',V(soma(bc,x=>x[1])),`Saldo de cada banco no fim de ${MESL[m].toLowerCase()}`);bc.forEach(([b,v])=>{cabe(22);const bb=REL?REL.banco(b,y):{n:b};T(48,yy,pdfCorta(bb.n,10,280,true),10,true);if(bb.d)TD(440,yy,bb.d,9.5,false,SV);TD(547,yy,V(v),10.5,true);L(yy-8);yy-=22;});}
  fecha();
  entregarPdf(pdfMontar(pags),`Relatorio completo - ${MESL[m]} ${y}${relArq()}.pdf`,`Relatório de ${mesTxt}.`);
  return pags.length;
}
function janelaRelatorio(){
  let y=ano, m=cur, vis=null; const ant=document.activeElement, w=document.createElement('div'); w.className='modal-fundo';
  const montar=()=>comVisaoDe(y,m,()=>{
    const Yy=yr(y), tem=calc(m,Yy).n>0, R=rendaItens(y,m), G=gastoRealItens(y,m), RB=itensReembolso(y,m), pes=[...new Set(RB.map(x=>x.pessoa).filter(Boolean))], ys=anos(), so=(a,f)=>a.reduce((s,x)=>s+f(x),0);
    const ln=(id,ico,t,s,off)=>`<button type="button" class="op rl-op" data-rl="${id}" ${off?'disabled':''}><i>${ico}</i><span>${t}<small>${s}</small></span><em>${ICO_PDF}PDF</em></button>`;
    w.innerHTML=`<div class="modal modal-lista folha rl" role="dialog" aria-modal="true" aria-label="Gerar relatório"><div class="sj-top"><h2>Gerar relatório</h2><button type="button" class="sj-x" data-x aria-label="Fechar">×</button></div>
      <div class="rl-mes"><button type="button" data-an="-1" aria-label="Mês anterior" ${y===ys[0]&&m===0?'disabled':''}>${svgN('<path d="M15 6l-6 6 6 6"/>')}</button><b aria-live="polite">${MESL[m]} ${y}</b><button type="button" data-an="1" aria-label="Próximo mês" ${y===ys[ys.length-1]&&m===11?'disabled':''}>${svgN('<path d="M9 6l6 6-6 6"/>')}</button></div>${REL&&REL.troca?REL.troca():''}
      <button type="button" class="rl-tudo" data-rl="tudo" ${tem?'':'disabled'}><i>${svgN('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6"/>')}</i><span><b>Relatório completo</b><small>${tem?'Resumo, categorias, renda, gastos, cartões, reembolsos, pendências, meta e patrimônio':'Nenhum lançamento neste mês'}</small></span></button>
      <p class="note rl-ou">Ou só uma parte</p>
      ${ln('renda',svgN('<path d="M12 4v13M6 11l6 6 6-6M5 21h14"/>'),'Renda',R.it.length?brl(R.tot):'Nada neste mês',!R.it.length)}
      ${ln('gasto',svgN('<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6"/>'),'Gasto real',G.itens.length?brl(so(G.itens,x=>x.sua)-so(G.soltos,x=>x.valor)):'Nada neste mês',!G.itens.length)}
      ${ln('reemb',ICO_REEMB,'Reembolsos',RB.length?`${brl(so(RB,x=>x.valor))}${pes.length>1?' · todas as pessoas':pes[0]?' · '+esc(pes[0]):''}`:'Nada neste mês',!RB.length)}
      ${pes.length?`<div class="rl-pes"><span class="note">Para enviar a uma pessoa:</span>${pes.map((p,i)=>`<button type="button" class="chip" data-rlp="${i}">${esc(p)}</button>`).join('')}</div>`:''}</div>`;
    w._pes=pes;
  },vis);
  const fim=()=>{document.removeEventListener('keydown',k);w.remove();ant&&ant.isConnected&&ant.focus();}, k=e=>{if(e.key==='Escape')fim();};
  w.addEventListener('click',e=>{
    const a=e.target.closest('[data-an]'), t=e.target.closest('[data-rlv]'), b=e.target.closest('[data-rl]'), p=e.target.closest('[data-rlp]');
    if(a){const n=norm(y,m+ +a.dataset.an);y=n.y;m=n.m;montar();const q=w.querySelector(`[data-an="${a.dataset.an}"]`);(q.disabled?w.querySelector('[data-x]'):q).focus();}
    else if(t){vis=t.dataset.rlv;montar();w.querySelector(`[data-rlv="${vis}"]`).focus();}
    else if(p){comVisaoDe(y,m,()=>pdfReembolso(y,m,w._pes[+p.dataset.rlp]),vis);fim();}
    else if(b){comVisaoDe(y,m,()=>({tudo:()=>pdfRelatorio(y,m),renda:()=>pdfRenda(y,m),gasto:()=>pdfGastoReal(y,m),reemb:()=>pdfRelatorio(y,m,'reembolsos')})[b.dataset.rl](),vis);fim();}
    else if(e.target===w||e.target.closest('[data-x]'))fim();
  });
  document.addEventListener('keydown',k); montar(); document.body.appendChild(w); w.querySelector('.rl-tudo').focus({focusVisible:false});
}
function menuMais(){
  const tela=(t,s)=>({i:icoAba(t),t:TITULOS[t],s,f:()=>irPara(t)});
  folha('Mais',[tela('ano','Resultado do ano, mês a mês'),{i:ICO_PDF,t:'Gerar relatório',s:'Renda, gastos, reembolsos ou tudo em PDF',f:janelaRelatorio},tela('ajustes','Categorias, cor do app, conta e backup'),
    {i:document.querySelector('#eye svg').outerHTML,t:hide()?'Mostrar valores':'Esconder valores',s:hide()?'Os valores estão escondidos':'Troca os números por pontinhos',f:()=>$n('eye').click()}]);
}
document.addEventListener('click',e=>{
  const c=s=>e.target.closest(s), ir=c('[data-ir]');
  if(ir)irPara(ir.dataset.ir); else if(c('[data-novo-menu]'))menuNovo(); else if(c('[data-menu-mais]'))menuMais();
});

/* período no celular: o mês fica no topo; tocar abre a janela com o ano e os meses */
const soAno=()=>['ano','metas','pat'].includes(tab);
function janelaPeriodo(){
  if(tab==='ajustes'||semPeriodo())return;
  const so=soAno(), ys=anos(), ini=ys[0], fimA=ys[ys.length-1]+1; let y=ano;
  const ant=document.activeElement, w=document.createElement('div'); w.className='modal-fundo';
  const seta=(d,l,off)=>`<button type="button" data-ano="${d}" aria-label="${l}" ${off?'disabled':''}>${svgN(d<0?'<path d="M15 6l-6 6 6 6"/>':'<path d="M9 6l6 6-6 6"/>')}</button>`;
  const montar=()=>{
    const Yy=Y[y];
    w.innerHTML=`<div class="modal pj" role="dialog" aria-modal="true" aria-label="Escolher ${so?'o ano':'o mês'}">
      <div class="pj-topo">${so?'<h2>Escolha o ano</h2>':seta(-1,'Ano anterior',y<=ini)+`<h2 aria-live="polite">${y}</h2>`+seta(1,'Próximo ano',y>=fimA)}</div>
      <div class="pj-grade">${so?ys.map(a=>`<button type="button" data-y="${a}" class="${a===ano?'on':''} ${a===HOJE_ANO?'hoje':''}">${a}</button>`).join('')
        :MES.map((n,i)=>{const c=Yy?calc(i,Yy):{n:0};return `<button type="button" data-m="${i}" aria-label="${MESL[i]} de ${y}" class="${y===ano&&i===cur?'on':''} ${y===HOJE_ANO&&i===today.getMonth()?'hoje':''}">${n}${c.n&&c.sobra<0?'<i title="Mês no vermelho"></i>':''}</button>`;}).join('')}</div>
      ${!so&&y===fimA?`<p class="note">${y} ainda não foi aberto. Escolha um mês para começar o ano.</p>`:''}
      <div class="pj-pe"><button type="button" class="cancela" data-x>Cancelar</button><button type="button" data-hoje>${so?'Ano atual':'Mês atual'}</button></div></div>`;
  };
  const fim=()=>{document.removeEventListener('keydown',k);w.remove();ant&&ant.isConnected&&ant.focus({preventScroll:true});}, k=e=>{if(e.key==='Escape')fim();};
  const ir=(a,m)=>{fim(); if(!anos().includes(a)){yr(a).keep=true;touch(cfgKey(a));} if(a!==ano)setAno(a); if(m!=null){cur=m;render();} voltarAoTopo();};
  w.addEventListener('click',e=>{
    const c=s=>e.target.closest(s);
    if(c('[data-ano]')){const d=+c('[data-ano]').dataset.ano;y+=d;montar();const b=w.querySelector(`[data-ano="${d}"]`);(b.disabled?w.querySelector('[data-x]'):b).focus();}
    else if(c('[data-m]'))ir(y,+c('[data-m]').dataset.m);
    else if(c('[data-y]'))ir(+c('[data-y]').dataset.y,null);
    else if(c('[data-hoje]'))ir(HOJE_ANO,so?null:today.getMonth());
    else if(e.target===w||c('[data-x]'))fim();
  });
  document.addEventListener('keydown',k); montar(); document.body.appendChild(w); (w.querySelector('.on')||w.querySelector('[data-x]')).focus();
}
if($n('pMes')) $n('pMes').onclick=janelaPeriodo;

function pintarNav(){
  if(!$n('pMes')) return; // página antiga em cache
  const aj=tab==='ajustes';
  const sp=semPeriodo();
  $n('pTela').textContent=tab==='mes'||aj||sp?'Meu Bolso':TITULOS[tab];
  $n('pTxt').textContent=aj?'Ajustes':sp?'Metas':soAno()?String(ano):`${MESL[cur]} ${ano}`;
  $n('pMes').classList.toggle('fixo',aj||sp);
  document.body.classList.toggle('tem-saldo',!!document.querySelector('#view .kpi-saldo'));
  const tc=document.querySelector('meta[name="theme-color"]'); if(tc&&noCelular())tc.content=(CORES[settings().cor]||CORES.floresta).l[0];
  const emMais=tab==='ano'||tab==='ajustes';
  document.querySelectorAll('#barra button').forEach(b=>{const on=b.dataset.ir===tab||('menuMais' in b.dataset&&emMais);b.classList.toggle('on',on);if(on)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
}
/* ---------- lista do mês no celular: lançamentos soltos na tela, agrupados por dia; a fatura abre na própria lista ---------- */
const listaCelular=(()=>{
const IC={casa:'<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',comida:'<path d="M7 3v8M4.5 3v5a2.5 2.5 0 0 0 5 0V3M7 11v10M17 3c-2 1-3 4-3 7h3zM17 3v18"/>',carro:'<path d="M4 16v-4l2-5h12l2 5v4zM4 12h16M7 16v2.5M17 16v2.5"/>',saude:'<path d="M12 20s-8-4.6-8-10.3A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 8 2.7C20 15.4 12 20 12 20z"/>',lazer:'<path d="M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4zM14 7v10"/>',presente:'<path d="M4 9h16v4H4zM6 13v7h12v-7M12 9v11M12 9c-4 0-5-5-2-5 2 0 2 5 2 5s0-5 2-5c3 0 2 5-2 5"/>',entra:'<path d="M12 4v13M6 11l6 6 6-6M5 21h14"/>',invest:'<path d="M4 17l5-6 4 4 7-8M15 7h5v5"/>',outro:'<path d="M4 4h8l8 8-8 8-8-8zM8 8h.01"/>'};
function icone(x){const c=(x.cat||'').toLowerCase();return x.tipo==='Investimento'?'invest':x.tipo!=='Despesa'?'entra':/morad|financ|casa/.test(c)?'casa':/aliment|mercado/.test(c)?'comida':/carro|combust|transp/.test(c)?'carro':/saúde|saude|cuidad/.test(c)?'saude':/lazer|esporte|viag/.test(c)?'lazer':/famíl|famil|presente|oferta/.test(c)?'presente':'outro';}
const N_OK=svgN('<path d="M5 12.5l4.5 4.5L19 7.5"/>'), N_BAIXO=svgN('<path d="M6 9l6 6 6-6"/>');
const entra=x=>x.tipo!=='Despesa'&&x.tipo!=='Investimento';
const dm=iso=>iso?`${iso.slice(8,10)}/${iso.slice(5,7)}`:'sem data';
const situ=(x,at)=>`<button type="button" class="paid vsit ${x.pago?'yes':'no'}" ${at}>${x.pago?N_OK:''}${x.pago?(entra(x)?'Recebido':'Pago'):(entra(x)?'A receber':'A pagar')}</button>`;
/* em ordem de data: desenho da categoria (o dia está no título do grupo); em outra ordem: a data do lançamento */
function selo(x){
  if(ORDM.c&&ORDM.c!=='data') return `<i class="vi vdt ${x.fat?'vfat':''}">${x.data?`<b>${+x.data.slice(8,10)}</b><small>${MES[+x.data.slice(5,7)-1].toLowerCase()}</small>`:'–'}</i>`;
  if(x.fat){const [,,a,b]=corCartao(x.k);return `<i class="vi"><u class="vcard" style="--c1:${a};--c2:${b}"></u></i>`;}
  return `<i class="vi vi-${x.tipo==='Investimento'?'inv':x.tipo==='Despesa'?'sai':'ent'}">${svgN(IC[icone(x)])}</i>`;
}
const valor=x=>`<b class="vv ${entra(x)?'pos':''}">${entra(x)?'+ ':''}${brl(x.valor)}</b>`;
function item(x){
  return `<div class="vl">${selo(x)}<div class="vmeio"><b class="vnome">${esc(x.desc)}</b>${valor(x)}<small class="vsubt">${esc(x.cat||x.tipo)}${metaTag(x)}${x.obs?`<br>${esc(x.obs)}`:''}</small><div class="vac">${situ(x,`data-vp="${x._i}"`)}<button type="button" class="del edt" data-ve="${x._i}" aria-label="Editar ${esc(x.desc)}">${ICO_LAPIS}</button><button type="button" class="del" data-vx="${x._i}" aria-label="Excluir ${esc(x.desc)}">${ICO_LIXO}</button></div></div></div>`;
}
function compra(x,k){
  const t=[x.total>1?`<span class="vt">Parcela ${x.parcela} de ${x.total}</span>`:'',x.assin?'<span class="vt">Assinatura</span>':'',x.terceiro?`<span class="vt vt-r">${ICO_REEMB}${esc(x.quem||'Outra pessoa')} ${x.recebido?'devolveu':'devolve'} ${brl(vReemb(x))}</span>`:'',
    guardado(x)&&cents(x.valor-guardado(x))<=0?(x.total===1?`<button type="button" class="vt vt-s on" data-vsep="${esc(x.id)}" aria-pressed="true">${ICO_COFRE}Guardado</button>`:`<span class="vt vt-s on">${ICO_COFRE}Guardado</span>`):k.separa&&x.total===1?`<button type="button" class="vt vt-s ${x.sep?'on':''}" data-vsep="${esc(x.id)}" aria-pressed="${!!x.sep}">${ICO_COFRE}${x.sep?'Separado':guardado(x)?`Falta separar ${brl(cents(x.valor-guardado(x)))}`:'Não separado'}</button>`:x.sep?`<span class="vt vt-s on">${ICO_COFRE}Separado</span>`:''].join('');
  return `<div class="vcp"><div class="vmeio"><b class="vnome">${esc(x.desc)}</b><b class="vv">${brl(x.valor)}</b><small class="vsubt">${dm(x.data)} · ${esc(x.cat||'Sem categoria')}</small><div class="vac"><button type="button" class="del edt" data-vce="${esc(x.id)}" aria-label="Editar ${esc(x.desc)}">${ICO_LAPIS}</button><button type="button" class="del" data-vcx="${esc(x.id)}" aria-label="Excluir ${esc(x.desc)}">${ICO_LIXO}</button></div></div>${t?`<div class="vtags">${t}</div>`:''}</div>`;
}
function fatura(x){
  const ab=!!F.cat||FAT_ABERTA.has(x.fat), f=x.f, resto=Math.max(0,f.total-f.sep), n=x.itens.length;
  return `<div class="vfatura ${ab?'aberta':''}"><div class="vl">${selo(x)}<div class="vmeio"><b class="vnome">${esc(x.desc)}</b>${valor(x)}<small class="vsubt">${F.cat?`${n} de ${f.n} compras`:`Vence ${dm(x.data)}`}</small><div class="vac">${situ(x,`data-act="fatpago" data-card="${esc(x.fat)}"`)}<button type="button" class="vabre" data-act="fatab" data-card="${esc(x.fat)}" aria-expanded="${ab}">${n} ${n===1?'compra':'compras'}${N_BAIXO}</button></div></div></div>
    ${ab?`<div class="vdentro">${f.sep?`<button type="button" class="vsepinfo" data-sepver="${esc(x.fat)}">${ICO_COFRE}<span><b>${brl(f.sep)} já separados</b><br>${resto>0.004?`Só ${brl(resto)} pesa em ${MESL[cur]}`:`Não pesa em ${MESL[cur]}`}</span></button>`:''}${x.itens.map(c=>compra(c,x.k)).join('')}<button type="button" class="vabre vir" data-goto="cartoes">Ver na aba Cartões</button></div>`:''}</div>`;
}
/* o que não é lançamento nem fatura: reembolsos dos cartões e dinheiro já separado para outra fatura */
function extras(){
  const t=tipoOk(F.tipo,'Reembolso')&&!F.cat?S.cc[cur].compras.filter(x=>x.terceiro&&naFaixa(vReemb(x),F.valor)&&sitOk(F.sit,!!x.recebido)):[], g={};
  if(tipoOk(F.tipo,'Despesa')&&!F.cat&&sitOk(F.sit,true))separadasNoMes(ano,cur).forEach(x=>{const k=[x.cartao,x._fy,x._fm].join('|');(g[k]=g[k]||[]).push(x);});
  const soma=(a,f)=>a.reduce((s,x)=>s+f(x),0), falta=t.filter(x=>!x.recebido);
  const a=t.length?`<div class="vl"><i class="vi vi-ent">${ICO_REEMB}</i><div class="vmeio"><b class="vnome">Reembolsos dos cartões</b><b class="vv pos">+ ${brl(soma(t,vReemb))}</b><small class="vsubt">${[...new Set(t.map(x=>x.quem||'Outra pessoa'))].map(esc).join(', ')}</small><div class="vac"><span class="pill ${falta.length?'part':'ok'}">${falta.length?`${falta.length} a receber`:'Recebido'}</span><button type="button" class="vabre" data-reemb="1">Ver</button></div></div></div>`:'';
  const b=Object.entries(g).filter(([,l])=>naFaixa(soma(l,x=>+x.valor||0),F.valor)).map(([k,l])=>{const [c,,m]=k.split('|');return `<div class="vl"><i class="vi vi-ent">${ICO_COFRE}</i><div class="vmeio"><b class="vnome">Separado para a fatura ${esc(nomeCartao(c))}</b><b class="vv">${brl(soma(l,x=>+x.valor||0))}</b><small class="vsubt">Fatura de ${MESL[m]}</small><div class="vac"><span class="pill ok">Separado</span><button type="button" class="vabre" data-sepmes="${esc(k)}">Ver</button></div></div></div>`;}).join('');
  return a||b?`<section class="vdia"><h3><span>Dos cartões</span></h3><div class="vsoltos">${b}${a}</div></section>`:'';
}
const dias=iso=>Math.round((new Date(iso+'T12:00')-new Date(hojeISO()+'T12:00'))/864e5);
const SEM=['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
function nomeDia(iso){if(!iso)return 'Sem data';const d=dias(iso),D=new Date(iso+'T12:00');return (d===0?'Hoje':d===-1?'Ontem':d===1?'Amanhã':SEM[D.getDay()])+`<small>${D.getDate()} de ${MESL[D.getMonth()].toLowerCase()}</small>`;}
function lista(){
  const l=S.months[cur].map((x,i)=>({...x,_i:i})).filter(x=>tipoOk(F.tipo,x.tipo)&&catOk(F.cat,x.cat)&&naFaixa(x.valor,F.valor)&&sitOk(F.sit,!!x.pago));
  const fs=!tipoOk(F.tipo,'Despesa')?[]:faturasDoMes(S,cur).map((f,i)=>{const k=CARTOES.find(z=>z.id===f.id)||{id:f.id,nome:'',vence:1};
      return {fat:f.id,f,k,_i:1e5+i,itens:comprasFatura(f.id).filter(x=>!F.cat||catOk(F.cat,x.cat)&&naFaixa(x.valor,F.valor)),desc:'Fatura '+nomeCartao(f.id),cat:'Cartão de crédito',tipo:'Despesa',valor:f.total,pago:f.pago,data:isoDe(ano,cur,Math.min(k.vence,diasNoMes(ano,cur)))};})
    .filter(x=>sitOk(F.sit,x.pago)&&(F.cat?x.itens.length:naFaixa(x.valor,F.valor)));
  const T=l.concat(fs).sort(ordMes), um=x=>x.fat?fatura(x):item(x);
  let h;
  if(!ORDM.c||ORDM.c==='data'){
    const g=new Map(); T.forEach(x=>{const d=x.data||'';if(!g.has(d))g.set(d,[]);g.get(d).push(x);});
    h=[...g].map(([d,a])=>`<section class="vdia"><h3><span>${nomeDia(d)}</span></h3><div class="vcx">${a.map(um).join('')}</div></section>`).join('');
  } else h=`<div class="vsoltos">${T.map(um).join('')}</div>`;
  const manual=fs.length&&S.months[cur].some(x=>x.tipo==='Despesa'&&x.cat==='Cartão de crédito');
  return (T.length?h:'<p class="note">Nenhum lançamento com esses filtros.</p>')+extras()+(manual?'<div class="banner">Este mês também tem uma fatura lançada à mão na categoria "Cartão de crédito". Se ela é a mesma fatura do cartão, apague a linha manual para não contar duas vezes.</div>':'');
}
function pintar(){
  const box=document.getElementById('lanc'); if(tab!=='mes'||!box)return;
  if(!S.months[cur].length&&!S.cc[cur].compras.length&&!separadasNoMes(ano,cur).length)return;   // mês vazio: fica o aviso de sempre
  const card=box.closest('.card'); card.classList.add('vista');
  const cc=card.querySelector('.ccbox'); if(cc)cc.remove();
  const o=card.querySelector('.ord-mob'); if(o){const on=ORDM.c==='desc';o.querySelector('.note').remove();o.insertAdjacentHTML('beforeend',`<button type="button" class="ord-bt ${on?'on':''}" data-ord="desc" aria-pressed="${on}">Nome${on?` ${ORDM.d>0?'▲':'▼'}`:''}</button>`);}
  box.innerHTML=lista();
}
document.getElementById('view').addEventListener('click',e=>{
  const b=e.target.closest('[data-vp],[data-ve],[data-vx],[data-vce],[data-vcx],[data-vsep]'); if(!b)return; const d=b.dataset,y=ano,m=cur;
  const c=S.cc[m].compras.find(z=>z.id===(d.vce||d.vcx||d.vsep));
  if(d.vp){const x=S.months[m][+d.vp];x.pago=!x.pago;touch(monthKey(y,m));render();}
  else if(d.ve)janelaEditar(+d.ve);
  else if(d.vx){const x=S.months[m][+d.vx];confirmar({titulo:'Excluir este lançamento?',texto:`O lançamento <b>${esc(x.desc)}</b> (${brl(x.valor)}) será excluído. Isso não pode ser desfeito.`}).then(s=>{if(!s)return;const a=yr(y).months[m],i=a.indexOf(x);if(i>=0){a.splice(i,1);touch(monthKey(y,m));}render();});}
  else if(d.vce)janelaEditarCompra(d.vce);
  else if(d.vsep&&c){alternaSep(c);touch(ccKey(y,m));render();}
  else if(d.vcx&&c)confirmar({titulo:c.total>1?'Excluir esta compra parcelada?':'Excluir esta compra?',texto:`A compra <b>${esc(c.desc)}</b>${c.total>1?' e todas as suas parcelas serão excluídas de todas as faturas':' será excluída da fatura'}. Isso não pode ser desfeito.`}).then(s=>{if(s){apagarGrupo(c.grupo);render();}});
});
return pintar;
})();
matchMedia('(max-width:899px)').addEventListener('change',()=>render());   // girou o tablet ou mudou a largura da janela
const renderTela=render; render=function(){renderTela();pintarNav();listaCelular();};

/* ---------- início ---------- */
applyLook();
(function iniciar(){
  const link=PREVIEW?null:lerLinkDoEmail();
  if(link&&link.erro){LOGIN_MODE='esqueci';showLogin(link.erro,'err');return;}
  if(link&&link.tipo==='recovery'){RECOVERY=link.j;LOGIN_MODE='nova';showLogin('');return;}
  if(link&&link.j){showLogin('Confirmando o seu e-mail…','ok');
    depoisDoLogin(link.j).then(()=>showBanner('E-mail confirmado. Bem-vindo ao Meu Bolso!')).catch(e=>{LOGIN_MODE='entrar';showLogin(traduzErro(e),'err');});return;}
  if(!logado()){LOGIN_MODE='entrar';showLogin('');return;}
  if(!PREVIEW&&!lsGet('owner',null)&&AUTH&&AUTH.user_id) lsSet('owner',AUTH.user_id); // aparelhos que já estavam conectados
  showApp(true); render();
  if(PREVIEW){setStatus('busy','Prévia: nada vai para a nuvem');showBanner('Prévia para validação. Os dados são de exemplo e ficam só neste navegador.');}
  else sync();
})();
