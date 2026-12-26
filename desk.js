/* ---------- computador: menu lateral, topo e mês com a cara do celular ---------- */
(()=>{
const LUPA={add:svgN('<path d="M12 5v14M5 12h14"/>'),esq:svgN('<path d="M15 6l-6 6 6 6"/>'),dir:svgN('<path d="M9 6l6 6-6 6"/>'),rel:svgN('<path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6"/>')};
const topo=$n('topo'),wrap=document.querySelector('.wrap'),lado=document.createElement('aside');lado.className='lado';lado.setAttribute('aria-label','Menu');
lado.innerHTML=`<div class="ld-marca"><img src="icons/icon-192.png" alt=""><div><b>Meu Bolso</b><small id="ldVis"></small></div></div>
 <button type="button" class="ld-add" data-novo-menu>${LUPA.add}<span>Adicionar</span></button><div class="ld-abas"></div>
 <div class="ld-pe"><button type="button" class="ld-b" id="ldRel">${LUPA.rel}<span>Gerar relatório</span></button></div>`;
wrap.prepend(lado);
/* as mesmas abas e botões de sempre, só mudam de lugar conforme a largura */
const abas=$n('tabs'),hr=topo.querySelector('.hright'),st=$n('status'),pe=lado.querySelector('.ld-pe'),anos=$n('years'),mes=$n('pMes'),cab=topo.querySelector('header');
const nav=document.createElement('div');nav.className='mv';nav.innerHTML=`<button type="button" data-mv="-1" aria-label="Voltar">${LUPA.esq}</button><button type="button" data-mv="1" aria-label="Avançar">${LUPA.dir}</button>`;
const tit=document.createElement('b');tit.className='dk-tit';
const grande=matchMedia('(min-width:900px)'),fimAbas=document.createComment('abas');abas.after(fimAbas);
function arruma(){if(grande.matches){lado.querySelector('.ld-abas').append(abas);pe.append(st);mes.after(nav);mes.before(tit);}else{fimAbas.before(abas);hr.append(st);nav.remove();tit.remove();}}
arruma();grande.addEventListener('change',arruma);
nav.addEventListener('click',e=>{const b=e.target.closest('[data-mv]');if(!b)return;const d=+b.dataset.mv;let y=ano,m=cur;if(tab==='mes'||tab==='cartoes'){m+=d;if(m<0){m=11;y--;}if(m>11){m=0;y++;}}else y+=d;
  if(y!==ano&&!anosNaTela().includes(y))return;ano=y;cur=m;S=yr(ano);render();});
const anosNaTela=()=>[...anos.querySelectorAll('[data-y]')].map(b=>+b.dataset.y);
$n('ldRel').addEventListener('click',()=>janelaRelatorio());
const o=render;render=function(){o();
  $n('ldVis').textContent=window.VISAO_TXT||(settings().nome?'Olá, '+settings().nome.split(' ')[0]:'Seu dinheiro em dia');
  document.body.dataset.tela=tab;tit.textContent=tab==='mes'||tab==='ajustes'?'':TITULOS[tab];tit.hidden=!tit.textContent;mes.hidden=semPeriodo();
  if(tab==='pat'&&grande.matches){const b=document.querySelector('#view .tbl'),u=[...Array(12).keys()].reverse().find(m=>totPat(S,m)!=null);if(b&&u>6)b.scrollLeft=9999;}
  const ys=anosNaTela();nav.hidden=tab==='ajustes'||semPeriodo();nav.children[0].disabled=ano===ys[0]&&(cur===0||!['mes','cartoes'].includes(tab));nav.children[1].disabled=ano===ys[ys.length-1]&&(cur===11||!['mes','cartoes'].includes(tab));};
})();
