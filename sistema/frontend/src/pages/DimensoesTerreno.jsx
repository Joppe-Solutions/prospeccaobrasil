import { remanescente } from '../lib/ativos';
import { medidas, calcularTerreno } from '../../../api/src/lib/terreno.mjs';
import { DecimalInput } from '../components/NumberFields';

export const camposTerreno = {
  areaLoteOriginal: ['Área total do lote original (m²)', 'Opcional. Informe se o lote original tiver área diferente da área do terreno.'],
  areaTotal: ['Área Total do Terreno (m²)', 'Largura × profundidade'],
  areaRecuo: ['Área de Recuo (m²)', 'Área total − (largura − recuos laterais) × (profundidade − recuos frontal e de fundos)'],
  areaRemanescente: ['Área remanescente (m²)', 'Área total do terreno − área de recuo'],
  areaConstruida: ['Área edificada (m²)', 'Opcional. Não altera as áreas do terreno.'],
  frenteImovel: ['Largura (m)', 'Frente do terreno'],
  profundidade: ['Profundidade (m)', ''],
  perimetro: ['Perímetro (m)', '2 × (largura + profundidade)'],
};

export default function DimensoesTerreno({ form, setForm }) {
  const m = form.medidasTerreno ? JSON.parse(form.medidasTerreno) : null;
  function atualizar(next) {
    const result = calcularTerreno(next);
    setForm(f => ({ ...f, frenteImovel: next.largura, profundidade: next.profundidade, medidasTerreno: JSON.stringify(next), ...(result.erro ? {} : result) }));
  }
  return <>
    <div className="wz-field wz-full">
      <label><input type="checkbox" checked={!!m} onChange={e => e.target.checked ? atualizar({ largura: form.frenteImovel ?? "", profundidade: form.profundidade ?? "" }) : setForm({ ...form, medidasTerreno: null })} /> Calcular pelas medidas do terreno retangular</label>
      <small>{m ? 'Medidas em metros. Recuos em branco valem zero.' : 'Para terrenos irregulares, informe os valores diretamente.'}</small>
    </div>
    {Object.entries(camposTerreno).map(([k, [nome, formula]]) => {
      const id = k === 'frenteImovel' ? 'largura' : k === 'profundidade' ? k : 'wz-' + k;
      const calculado = k === 'areaRemanescente' || (!!m && ['areaTotal','areaRecuo','perimetro'].includes(k));
      const valor = k === 'areaRemanescente' ? remanescente(form) : form[k];
      return <div key={k} className="wz-field wz-full">
        <label htmlFor={id}>{nome}</label>
        <DecimalInput fixo id={id} readOnly={calculado} value={valor ?? ''} onChange={v =>
          m && ['largura','profundidade'].includes(id) ? atualizar({ ...m, [id]: v }) : setForm({ ...form, [k]: v })} />
        {formula && <small>{formula}</small>}
      </div>;
    })}
    {m && Object.entries(medidas).filter(([k]) => !['largura','profundidade'].includes(k)).map(([k, nome]) => <div key={k} className="wz-field">
      <label htmlFor={k}>{nome} (m)</label><DecimalInput fixo id={k} value={m[k] ?? ''} onChange={v => atualizar({ ...m, [k]: v })} />
    </div>)}
    {m && calcularTerreno(m).erro && <small role="alert" className="wz-full">{calcularTerreno(m).erro}</small>}
  </>;
}
