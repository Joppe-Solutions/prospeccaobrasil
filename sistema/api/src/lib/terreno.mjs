export const medidas = { largura: 'Largura', profundidade: 'Profundidade', frontal: 'Recuo frontal', fundos: 'Recuo de fundos', esquerda: 'Recuo esquerdo', direita: 'Recuo direito' };
export function calcularTerreno(m) {
  const [l, p, f, t, e, d] = Object.keys(medidas).map(k => Number(m[k] || 0));
  const arred = n => Math.round(n * 100) / 100;
  if (!(l > 0 && p > 0) || [l,p,f,t,e,d].some(n => !Number.isFinite(n) || n < 0)) return { erro: 'Informe largura e profundidade positivas e recuos válidos.' };
  if (l < e + d || p < f + t) return { erro: 'Os recuos excedem as dimensões do terreno.' };
  return { areaTotal: arred(l*p), perimetro: arred(2*(l+p)), areaRecuo: arred(l*p - (l-e-d)*(p-f-t)) };
}
