/** Onde fica a escolha de tema. Vale para o navegador inteiro (cliente, caixa e painel), não para a conta. */
export const THEME_KEY = 'acumulae:theme';
export const DARK_QUERY = '(prefers-color-scheme: dark)';

/**
 * Roda no <head>, antes da primeira pintura, para a tela não piscar clara em quem usa o tema escuro.
 * Define o <html data-theme> e o mantém em dia quando o tema do aparelho muda ou outra aba troca a escolha.
 * As cores de cada tema ficam em globals.css; a troca pela interface, em lib/theme.ts.
 * (Arquivo separado do theme.ts porque o layout raiz, que é do servidor, não pode importar hooks.)
 */
export const THEME_INIT_SCRIPT = `(function(){var m=matchMedia('${DARK_QUERY}');function a(){var p=null;try{p=localStorage.getItem('${THEME_KEY}')}catch(e){}document.documentElement.dataset.theme=p==='dark'||(p!=='light'&&m.matches)?'dark':'light'}a();m.addEventListener('change',a);addEventListener('storage',a)})()`;
