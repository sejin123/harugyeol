const paths = {
  observe:'M3 5h18v16H3z M7 3v4 M17 3v4 M3 10h18 M8 15l3 3 5-5',
  user:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21v-1a8 6 0 0 1 16 0v1',
  exit:'M10 4H4v16h6 M9 12h12m-5-5 5 5-5 5',
  lock:'M4 10h16v11H4z M7 10V8a5 5 0 0 1 10 0v2 M12 15v2',
  eye:'M2 12Q12 -3 22 12Q12 27 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  hiddenEye:'M3 3l18 18 M9 5.2Q16 3.5 22 12l-2.5 3 M5 8l-3 4q6 9 14 6',
  leaf:'M20 3Q21 17 14 19Q5 22 5 14Q5 7 12 6Q18 5 20 3 M3 22L15 10',
  file:'M5 2H15L20 7V22H5Z M14 2V8H20 M9 12H16 M9 16H16',
  settings:'M3 6h7m4 0h7M3 18h12m4 0h2M3 12h2m4 0h12 M14 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M9 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M19 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  bell:'M4 17h16l-2-3V9a6 6 0 0 0-12 0v5z M10 20q2 3 4 0 M12 2v1',
  moon:'M21 14A9 9 0 1 1 10 3a8 8 0 0 0 11 11',
  pause:'M8 5v14m8-14v14', stop:'M5 5H19V19H5Z',
  board:'M3 4h18v16H3z M9 4v16M15 4v16',
  layout:'M3 4h7v7H3z M14 4h7v7h-7z M3 15h7v6H3z M14 15h7v6h-7z',
  timer:'M21 13a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M10 1h4 M12 4V1 M12 8v5l3 2 M18 6l2-2',
  chart:'M4 20V10 M11 20V4 M18 20v-7',
  download:'M12 3v12 M7 10l5 5 5-5 M4 15v5h16v-5',
  info:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M12 11v5 M12 7.4v.4',
  plus:'M12 5v14 M5 12h14', close:'M5 5l14 14 M5 19L19 5',
  calendar:'M3 5h18v16H3z M7 3v4 M17 3v4 M3 10h18 M8 15h2',
  next:'M5 12h14 M13 6l6 6-6 6', check:'M4 13l5 5L20 6',
  list:'M9 6h12 M9 12h12 M9 18h12 M2 6l1 1 2-3 M2 12l1 1 2-3 M2 18l1 1 2-3',
  pie:'M11 3a9 9 0 1 0 10 10H11z M15 2v7h7a8 8 0 0 0-7-7Z',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0 M16 16l5 5',
  edit:'M4 16L17 3l4 4L8 20l-5 1z M14 6l4 4',
  trash:'M3 6h18 M6 6l1 15h10l1-15 M9 6V3h6v3 M10 10v7 M14 10v7',
  history:'M3 11a9 9 0 1 1 1 6 M3 5v6h6 M12 7v6l4 2',
  play:'M6 4l14 8-14 8z', down:'M6 9l6 6 6-6', sort:'M4 6h16 M4 12h11 M4 18h6',
  clock:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M12 6v6l4 2',
  book:'M12 6C9 4 6 4 2 4v15q6-1 10 1 4-2 10-1V4q-6-1-10 2v14',
  flag:'M5 22V4q3-3 8 0t8 0v10q-4 3-8 0t-8 0',
  back:'M19 12H5 M11 6l-6 6 6 6'
};
export const icon = name => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
export const esc = v => String(v??'').replace(/[&<>"']/g, ch => '&#'+ch.charCodeAt(0)+';');
export const priority = ['','높음','보통','낮음'];
export const minutes = n => n.toLocaleString('ko-KR')+'분';
export const dates = (a,b) => a.replaceAll('-','.')+' – '+b.replaceAll('-','.');
export const button = (action,label,ico='',classes='light',id='') =>
  `<button type="button" class="${classes}" data-act="${action}" data-id="${id}">${ico?icon(ico):''}${label}</button>`;
export const tool = (action,label,ico,id) => `<button type="button" class="tool" title="${label}" aria-label="${label}" data-act="${action}" data-id="${id}">${icon(ico)}</button>`;
