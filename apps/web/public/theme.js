// Antes de pintar, para no enseñar un instante el tema contrario. Sin preferencia guardada manda el sistema.
const theme = localStorage.getItem('theme');
if (theme) document.documentElement.dataset.theme = theme;
