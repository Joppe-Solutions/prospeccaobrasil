import { remanescente } from '../lib/ativos';
import { medidas, calcularTerreno } from '../../../api/src/lib/terreno.mjs';
import { DecimalInput } from '../components/NumberFields';

export const camposTerreno = {
  areaTotal: ['Área Total do Terreno (m²)', 'Largura × profundidade'],
  areaRecuo: ['Área de Recuo (m²)', 'Área total − (largura − recuos laterais) × (profundidade − recuos frontal e de fundos)'],
  areaRemanescente: ['Área remanescente (m²)', 'Área total do terreno − área de recuo'],
  areaConstruida: ['Área construída (m²)', 'Opcional. Não altera as áreas do terreno.'],
  perimetro: ['Perímetro (m)', '2 × (largura + profundidade)'],
};

export default function DimensoesTerreno({ form, setForm }) {
  const m = form.medidasTerreno ? JSON.parse(form.medidasTerreno) : null;
  function atualizar(next) {
    const result = calcularTerreno(next);
    setForm(f => ({ ...f, profundidade: next.profundidade, medidasTerreno: JSON.stringify(next), ...(result.erro ? {} : result) }));
  }
  return <>
    <div className="wz-field wz-full">
      <label><input type="checkbox" checked={!!m} onChange={e => e.target.checked ? atualizar({ profundidade: form.profundidade ?? "" }) : setForm({ ...form, medidasTerreno: null })} /> Calcular pelas medidas do terreno retangular</label>
      <small>{m ? 'Medidas em metros. Recuos em branco valem zero.' : 'Para terrenos irregulares, informe os valores diretamente.'}</small>
    </div>
    <div className="wz-field">
      <label htmlFor="profundidade">Profundidade do Terreno (m)</label>
      <DecimalInput fixo id="profundidade" value={form.profundidade ?? ''} onChange={profundidade => m ? atualizar({ ...m, profundidade }) : setForm({ ...form, profundidade })} />
    </div>
    {m && Object.entries(medidas).filter(([k]) => k !== 'profundidade').map(([k, nome]) => <div key={k} className="wz-field">
      <label htmlFor={k}>{nome} (m)</label><DecimalInput fixo id={k} value={m[k] ?? ''} onChange={v => atualizar({ ...m, [k]: v })} />
    </div>)}
    {m && calcularTerreno(m).erro && <small role="alert" className="wz-full">{calcularTerreno(m).erro}</small>}
    {Object.entries(camposTerreno).map(([k, [nome, formula]]) => <div key={k} className="wz-field wz-full">
      <label htmlFor={'wz-' + k}>{nome}</label><DecimalInput fixo id={'wz-' + k} readOnly={k === 'areaRemanescente' || (!!m && k !== 'areaConstruida')} value={(k === 'areaRemanescente' ? remanescente(form) : form[k]) ?? ''} onChange={v => setForm({ ...form, [k]: v })} />
      <small>{formula}</small>
    </div>)}
  </>;
}
