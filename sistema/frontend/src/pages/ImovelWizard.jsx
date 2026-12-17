import { caminhoAtivo, categorias as CATEGORIAS, ehTerreno } from '../lib/ativos';
import { remanescente } from '../lib/ativos';
import DimensoesTerreno, { camposTerreno } from './DimensoesTerreno';
import { useEffect, useRef, useState } from 'react';
import Selecao from '../components/Selecao';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowSquareOut, Buildings, Plus, Trash } from '@phosphor-icons/react';
import { api, enviarFotos, fmtNum, lerCoordenadas, mapsUrl, MAPS_AUTO, PADRAO_COORDENADAS, registroProfissional, STATUS, TIPOS_IMOVEL, TIPOS_PARCEIRO } from '../lib/api';
import FormWizard, { WizardReview } from '../components/FormWizard';
import PhotoUploader from '../components/PhotoUploader';
import MapaPonto from '../components/MapaPonto';
import { CampoNumerico, DecimalInput } from '../components/NumberFields';
import { documentoValido, mascararDocumento } from '../lib/numeros';
import ParceiroCampos, { validarParceiro } from '../components/ParceiroCampos';
import EmpresaVinculo from '../components/EmpresaVinculo';
import { avisar } from '../lib/avisos';
import { avisoClientes } from '../lib/bairros';


const SELECTS = {
  tipo: Object.entries(TIPOS_IMOVEL),
  status: [['disponivel', 'Disponível'], ['em_analise', 'Em análise'], ['concluido', 'Concluído'], ['inativo', 'Inativo']],
  categoria: Object.entries(CATEGORIAS),
};

const STEPS = [
  { id: 'identificacao', title: 'Identificação', subtitle: 'Código e situação', heading: 'Como o imóvel se apresenta', description: 'Informações básicas usadas nas listagens e na apresentação pública.',
    fields: [
      { k: 'codigo', l: 'Código', ph: 'PB-007' }, { k: 'titulo', l: 'Título interno', ph: 'Ex.: Esquina Loja A' },
      { k: 'tipo', l: 'Tipo', type: 'select' }, { k: 'categoria', l: 'Categoria', type: 'select' },
      { k: 'status', l: 'Status', type: 'select' },
    ] },
  { id: 'endereco', title: 'Endereço', subtitle: 'Localização do ponto', heading: 'Onde fica o imóvel', description: 'Endereço exibido no documento de apresentação enviado aos clientes.',
    fields: [
      { k: 'endereco', l: 'Logradouro', ph: 'Av. Cônego Vasconcelos', full: true, req: true }, { k: 'numero', l: 'Número' }, { k: 'complemento', l: 'Complemento', ph: 'Loja A' },
      { k: 'bairro', l: 'Bairro' }, { k: 'cidade', l: 'Cidade', req: true }, { k: 'uf', l: 'UF' }, { k: 'cep', l: 'CEP' },
    ] },
  { id: 'dimensoes', title: 'Dimensões', subtitle: 'Áreas e medidas', heading: 'Dimensões', description: 'Áreas por pavimento ou ambiente e medidas exibidas no bloco "Dimensões" da apresentação.',
    fields: [
      { k: 'areaUtil', l: 'Área útil (m²)', fmt: 'decimal' },
      { k: 'peDireito', l: 'Pé direito (mts)', fmt: 'decimal' },
      { k: 'frenteImovel', l: 'Frente do imóvel (mts)', fmt: 'decimal' },
      { k: 'vagas', l: 'Vagas de estacionamento', fmt: 'inteiro' },
      { k: 'acessibilidade', l: 'Acessibilidade', type: 'textarea', full: true },
      { k: 'infraestrutura', l: 'Infraestrutura e estado de conservação', type: 'textarea', full: true },
      { k: 'restricoesUso', l: 'Restrições de uso / atividades permitidas', type: 'textarea', full: true },
    ] },
  { id: 'termos', title: 'Termos', subtitle: 'Valores e contrato', heading: 'Termos comerciais', description: 'Valores mensais e condições que aparecem no bloco "Termos comerciais".',
    fields: [
      { k: 'cdu', l: 'CDU — cessão de direito de uso (R$)', fmt: 'dinheiro' }, { k: 'aluguel', l: 'Aluguel (R$)', fmt: 'dinheiro' },
      { k: 'iptu', l: 'IPTU (R$)', fmt: 'dinheiro' }, { k: 'condominio', l: 'Condomínio (R$)', fmt: 'dinheiro' },
      { k: 'carenciaMeses', l: 'Carência (meses)', fmt: 'inteiro' },
      { k: 'precoVenda', l: 'Preço de venda (R$)', fmt: 'dinheiro' }, { k: 'periodoContrato', l: 'Período de contrato', ph: '5 anos' },
    ] },
  { id: 'vinculos', title: 'Vínculos', subtitle: 'Responsável e executivo comercial', heading: 'Proprietário, operador, executivo comercial e observações', description: 'Identifique o proprietário, o operador do ponto e quem trouxe o imóvel.',
    fields: [
      { k: 'descricao', l: 'Descrição', type: 'textarea', full: true }, { k: 'observacoes', l: 'Observações (exibidas na apresentação pública)', type: 'textarea', full: true },
    ] },
];

const SUGESTOES_AREA = ['Térreo', '1º piso', '2º piso', '3º piso', 'Piso área de venda', 'Jirau', 'Mezanino', 'Subsolo', 'Depósito', 'Área externa'];
const somaAreas = areas => Math.round(areas.reduce((n, a) => n + (Number(a.area) || 0), 0) * 100) / 100;

// Composição de áreas (quantas linhas o imóvel precisar) + ABL sugerida pela soma.
function Dimensoes({ form, setForm, ablAuto, setAblAuto }) {
  const areas = form.areas;
  const soma = somaAreas(areas);
  const setAreas = next => setForm(f => ({ ...f, areas: next, ...(ablAuto ? { areaTotal: somaAreas(next) || '' } : {}) }));
  const editar = (index, campo, valor) => setAreas(areas.map((a, n) => n === index ? { ...a, [campo]: valor } : a));
  const usarSoma = () => { setAblAuto(true); setForm(f => ({ ...f, areaTotal: soma || '' })); };
  return <>
    <div className="wz-field wz-full">
      <label id="wz-areas-label">Áreas por pavimento ou ambiente</label>
      <small>Adicione uma linha para cada andar ou espaço: térreo, 2º piso, jirau, mezanino, depósito…</small>
      <ul className="wz-areas" aria-labelledby="wz-areas-label">
        {areas.map((a, index) => <li key={index}>
          <input aria-label={`Nome da área ${index + 1}`} list="wz-areas-sugestoes" placeholder="Ex.: 2º piso" maxLength={60} value={a.nome} onChange={e => editar(index, 'nome', e.target.value)} required={a.area !== '' && a.area != null} />
          <DecimalInput fixo aria-label={`Metragem da área ${index + 1} (m²)`} placeholder="m²" value={a.area ?? ''} onChange={v => editar(index, 'area', v)} required={!!a.nome.trim()} />
          <button type="button" className="icon-button" aria-label={`Remover área ${index + 1}`} onClick={() => setAreas(areas.filter((_, n) => n !== index))}><Trash size={16} /></button>
        </li>)}
      </ul>
      <datalist id="wz-areas-sugestoes">{SUGESTOES_AREA.map(s => <option key={s} value={s} />)}</datalist>
      <div><button type="button" className="btn btn-ghost btn-sm" onClick={() => setAreas([...areas, { nome: '', area: '' }])}><Plus size={15} /> Adicionar área</button></div>
    </div>
    <div className="wz-field">
      <label htmlFor="wz-areaTotal">Área Bruta Locável — ABL (m²)</label>
      <DecimalInput fixo id="wz-areaTotal" value={form.areaTotal ?? ''} onChange={v => { setAblAuto(false); setForm(f => ({ ...f, areaTotal: v })); }} />
      {ablAuto
        ? <small>Sugerida pela soma das áreas acima. Você pode alterar.</small>
        : soma > 0 && soma !== Number(form.areaTotal)
          ? <small>Soma das áreas: {fmtNum(soma)} m². <button type="button" className="wz-link" onClick={usarSoma}>Usar a soma</button></small>
          : null}
    </div>
  </>;
}

const PESSOA_VAZIA = { tipoPessoa: 'pf', nome: '', documento: '', empresaId: null, empresaNome: '', telefone: '', email: '', marca: '' };

// Seleciona um cadastro existente (proprietário ou operador do ponto) ou cria um novo ali mesmo.
function VinculoPessoa({ papel, value, onChange, lista, onCriado }) {
  const operador = papel === 'operador';
  const rotulo = operador ? 'Operador do ponto' : 'Proprietário';
  const prefixo = operador ? 'nvo' : 'nv';
  const [criando, setCriando] = useState(false);
  const [nova, setNova] = useState(PESSOA_VAZIA);
  const [erro, setErro] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setNova(n => ({ ...n, [k]: v }));
  async function criar() {
    setErro('');
    if (!nova.nome.trim()) return setErro('Informe o nome.');
    if (nova.documento && !documentoValido(nova.documento, nova.tipoPessoa === 'pj' ? 'juridica' : 'fisica')) return setErro(`${nova.tipoPessoa === 'pj' ? 'CNPJ' : 'CPF'} inválido.`);
    setBusy(true);
    try {
      const p = await api('/proprietarios', { method: 'POST', body: JSON.stringify({ ...nova, nome: nova.nome.trim(), papel }) });
      onCriado(p); onChange(String(p.id)); setCriando(false); setNova(PESSOA_VAZIA);
    } catch (e) { setErro(e.message); } finally { setBusy(false); }
  }
  return <div className="wz-field wz-full">
    <label htmlFor={`wz-vinc-${papel}`}>{rotulo} (cadastro)</label>
    <Selecao id={`wz-vinc-${papel}`} value={value ?? ''} onChange={e => onChange(e.target.value)}>
      <option value="">Não vinculado</option>
      {lista.map(o => <option key={o.id} value={String(o.id)}>{o.nome}{operador && o.marca ? ` · ${o.marca}` : ''}</option>)}
    </Selecao>
    {!criando && <small><button type="button" className="wz-link" onClick={() => setCriando(true)}>+ Cadastrar {operador ? 'novo operador' : 'novo proprietário'}</button></small>}
    {criando && <div className="wz-inline-create">
      <strong>{operador ? 'Novo operador do ponto' : 'Novo proprietário'}</strong>
      {erro && <div className="alert error" role="alert">{erro}</div>}
      <div className="wz-grid">
        <div className="wz-field"><label htmlFor={`${prefixo}-tipo`}>Tipo de pessoa</label><Selecao id={`${prefixo}-tipo`} value={nova.tipoPessoa} onChange={e => setNova(n => ({ ...n, tipoPessoa: e.target.value, documento: '' }))}><option value="pf">Pessoa física</option><option value="pj">Pessoa jurídica</option></Selecao></div>
        <div className="wz-field"><label htmlFor={`${prefixo}-nome`}>{nova.tipoPessoa === 'pj' ? 'Razão social' : 'Nome'}</label><input id={`${prefixo}-nome`} value={nova.nome} onChange={e => set('nome', e.target.value)} /></div>
        {operador && <div className="wz-field"><label htmlFor={`${prefixo}-marca`}>Marca / bandeira</label><input id={`${prefixo}-marca`} value={nova.marca} onChange={e => set('marca', e.target.value)} placeholder="Ex.: Farmácia Exemplo" /></div>}
        <div className="wz-field"><label htmlFor={`${prefixo}-doc`}>CPF/CNPJ</label><input id={`${prefixo}-doc`} inputMode="numeric" value={nova.documento} onChange={e => set('documento', mascararDocumento(e.target.value, nova.tipoPessoa === 'pj' ? 'juridica' : 'fisica'))} /></div>
        {nova.tipoPessoa === 'pj' && <EmpresaVinculo id={`${prefixo}-empresa`} className="wz-field" empresaId={nova.empresaId} empresaNome={nova.empresaNome} onChange={v => setNova(n => ({ ...n, ...v }))} />}
        <div className="wz-field"><label htmlFor={`${prefixo}-tel`}>Telefone</label><input id={`${prefixo}-tel`} value={nova.telefone} onChange={e => set('telefone', e.target.value)} /></div>
        <div className="wz-field"><label htmlFor={`${prefixo}-email`}>E-mail</label><input id={`${prefixo}-email`} type="email" value={nova.email} onChange={e => set('email', e.target.value)} /></div>
      </div>
      <div className="wz-inline-actions"><button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => { setCriando(false); setErro(''); }}>Cancelar</button><button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={criar}>{busy ? 'Salvando...' : 'Cadastrar e selecionar'}</button></div>
    </div>}
  </div>;
}

const PARCEIRO_VAZIO = { tipo: 'consultor', tipoPessoa: 'pf', nome: '', documento: '', creci: '', creciUf: 'RJ', oab: '', oabUf: 'RJ', telefone: '' };

// Parceiro (quem trouxe o imóvel): escolhe um cadastrado ou cria ali mesmo, com o registro do tipo
function VinculoParceiro({ value, onChange, lista, onCriado }) {
  const [criando, setCriando] = useState(false);
  const [novo, setNovo] = useState(PARCEIRO_VAZIO);
  const [erro, setErro] = useState('');
  const [busy, setBusy] = useState(false);
  async function criar() {
    const msg = validarParceiro(novo);
    if (msg) return setErro(msg);
    setBusy(true); setErro('');
    try {
      const p = await api('/parceiros', { method: 'POST', body: JSON.stringify({ ...novo, nome: novo.nome.trim() }) });
      onCriado(p); onChange(String(p.id)); setCriando(false); setNovo(PARCEIRO_VAZIO);
    } catch (e) { setErro(e.message); } finally { setBusy(false); }
  }
  return <div className="wz-field wz-full">
    <label htmlFor="wz-parceiroId">Executivo comercial (quem trouxe)</label>
    <Selecao id="wz-parceiroId" value={value ?? ''} onChange={e => onChange(e.target.value)}>
      <option value="">Não vinculado</option>
      {lista.map(o => <option key={o.id} value={String(o.id)}>{[o.nome, TIPOS_PARCEIRO[o.tipo], registroProfissional(o)].filter(Boolean).join(' · ')}</option>)}
    </Selecao>
    {!criando && <small><button type="button" className="wz-link" onClick={() => setCriando(true)}>+ Cadastrar executivo comercial</button></small>}
    {criando && <div className="wz-inline-create">
      <strong>Novo executivo comercial</strong>
      {erro && <div className="alert error" role="alert">{erro}</div>}
      <div className="wz-grid">
        <ParceiroCampos form={novo} setForm={setNovo} prefixo="np" classe="wz-field" />
        <div className="wz-field"><label htmlFor="np-tel">Telefone</label><input id="np-tel" value={novo.telefone} onChange={e => setNovo(n => ({ ...n, telefone: e.target.value }))} /></div>
      </div>
      <div className="wz-inline-actions"><button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => { setCriando(false); setErro(''); }}>Cancelar</button><button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={criar}>{busy ? 'Salvando...' : 'Cadastrar e selecionar'}</button></div>
    </div>}
  </div>;
}

function Field({ def, value, onChange, options }) {
  const selectOptions = def.optionsKey
    ? [['', 'Não vinculado'], ...(options[def.optionsKey] || []).map(o => [String(o.id), def.optionsKey === 'parceiros' ? [o.nome, TIPOS_PARCEIRO[o.tipo], registroProfissional(o)].filter(Boolean).join(' · ') : o.nome])]
    : def.opcoes || SELECTS[def.k];
  return <div className={`wz-field ${def.full ? 'wz-full' : ''}`}>
    <label htmlFor={`wz-${def.k}`}>{def.l}{def.req && <span className="wz-required">*</span>}</label>
    {def.type === 'select'
      ? <Selecao id={`wz-${def.k}`} value={value ?? ''} onChange={e => onChange(e.target.value)}>{selectOptions.map(([v, l]) => <option key={v || '_'} value={v}>{l}</option>)}</Selecao>
      : def.type === 'textarea'
        ? <textarea id={`wz-${def.k}`} value={value || ''} onChange={e => onChange(e.target.value)} />
        : def.fmt
          ? <CampoNumerico id={`wz-${def.k}`} formato={def.fmt} fixo={def.fmt !== 'inteiro'} value={value ?? ''} onChange={onChange} required={def.req} />
          : <input id={`wz-${def.k}`} type={def.type || 'text'} placeholder={def.ph || ''} value={value ?? ''} onChange={e => onChange(e.target.value)} required={def.req} />}
  </div>;
}

export default function ImovelWizard({ terrenoInicial = false }) {
  const { codigo } = useParams();
  const base = terrenoInicial ? '/terrenos' : '/imoveis';
  const caminho = codigo ? base + '/' + encodeURIComponent(codigo) : null;
  const [naoEncontrado, setNaoEncontrado] = useState(false);
  const nav = useNavigate();
  const [form, setForm] = useState({ tipo: 'locacao', status: 'disponivel', categoria: terrenoInicial ? 'terreno' : 'loja', uf: 'RJ', proprietarioId: '', operadorId: '', parceiroId: '', areas: [{ nome: '', area: '' }] });
  const [ablAuto, setAblAuto] = useState(true);
  const [options, setOptions] = useState({ proprietarios: [], operadores: [], parceiros: [] });
  // Fotos: tudo é aplicado ao salvar (cancelar o formulário descarta as mudanças)
  const [fotos, setFotos] = useState([]);
  const [pendentes, setPendentes] = useState([]);
  const [capa, setCapa] = useState('');
  const salvo = useRef(caminho);
  const seq = useRef(0);
  const [loading, setLoading] = useState(!!codigo);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    Promise.all([
      api('/proprietarios').catch(() => []),
      api('/parceiros').catch(() => []),
    ]).then(([proprietarios, parceiros]) => setOptions({
      proprietarios: (proprietarios || []).filter(p => p.status === 'ativo' && (p.papel || 'proprietario') === 'proprietario'),
      operadores: (proprietarios || []).filter(p => p.status === 'ativo' && p.papel === 'operador'),
      parceiros: (parceiros || []).filter(p => p.status === 'ativo'),
    }));
  }, []);

  useEffect(() => {
    if (!caminho) return;
    api(caminho).then(data => {
      const areas = (data.areas || []).map(a => ({ nome: a.nome, area: a.area }));
      setForm({
        ...data, areas,
        frenteImovel: data.medidasTerreno ? JSON.parse(data.medidasTerreno).largura ?? data.frenteImovel : data.frenteImovel,
        proprietarioId: data.proprietarioId ?? '',
        operadorId: data.operadorId ?? '',
        parceiroId: data.parceiroId ?? '',
        categoria: data.categoria || 'loja',
        coordenadas: data.latitude != null && data.longitude != null ? `${data.latitude}, ${data.longitude}` : '',
      });
      setAblAuto(data.areaTotal == null || (areas.length > 0 && Number(data.areaTotal) === somaAreas(areas)));
      setFotos(data.fotos || []);
    }).catch(e => { setNaoEncontrado(e.status === 404); setErr(e.message); }).finally(() => setLoading(false));
  }, [caminho]);

  const pendentesRef = useRef(pendentes);
  pendentesRef.current = pendentes;
  useEffect(() => () => pendentesRef.current.forEach(p => URL.revokeObjectURL(p.src)), []);

  const close = () => nav(-1);

  const propNome = options.proprietarios.find(p => String(p.id) === String(form.proprietarioId))?.nome
    || form.proprietarioRel?.nome;
  const operNome = options.operadores.find(p => String(p.id) === String(form.operadorId))?.nome
    || form.operador?.nome;
  const criado = papel => p => setOptions(o => ({ ...o, [papel === 'operador' ? 'operadores' : 'proprietarios']: [...o[papel === 'operador' ? 'operadores' : 'proprietarios'], p] }));
  const parcNome = options.parceiros.find(p => String(p.id) === String(form.parceiroId))?.nome
    || form.parceiro?.nome;

  const coord = lerCoordenadas(form.coordenadas);
  const coordInvalida = !!String(form.coordenadas || '').trim() && !coord;
  const mapa = mapsUrl({ ...form, latitude: coord?.lat ?? null, longitude: coord?.lon ?? null });
  const mapaManual = !!form.googleMapsUrl && !form.googleMapsUrl.startsWith(MAPS_AUTO);
  const itensFoto = [
    ...fotos.map(f => ({ key: `e:${f.id}`, src: `/uploads/${f.arquivo}`, principal: f.principal })),
    ...pendentes.map(p => ({ key: p.key, src: p.src, pendente: true })),
  ];
  const capaKey = itensFoto.some(f => f.key === capa) ? capa : (itensFoto.find(f => f.principal) || itensFoto[0])?.key;
  const removerFoto = key => {
    if (key.startsWith('e:')) return setFotos(list => list.filter(f => `e:${f.id}` !== key));
    setPendentes(list => list.filter(p => { if (p.key === key) URL.revokeObjectURL(p.src); return p.key !== key; }));
  };

  if (naoEncontrado) return <div className="empty"><h1>404 · Registro não encontrado</h1><a href={base}>Voltar à lista</a></div>;
  const medida = v => v == null || v === '' ? '—' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const terreno = ehTerreno(form.categoria);
  const steps = [
    ...STEPS.map(step => ({
      ...step,
      ...(terreno && step.id === 'dimensoes' ? { description: 'Medidas do lote e recuos.' } : {}),
      content: <div className="wz-grid">
        {step.id === 'dimensoes' && terreno && <DimensoesTerreno form={form} setForm={setForm} />}
        {step.id === 'dimensoes' && !terreno && <Dimensoes form={form} setForm={setForm} ablAuto={ablAuto} setAblAuto={setAblAuto} />}
        {step.id === 'vinculos' && <VinculoPessoa papel="proprietario" value={form.proprietarioId} lista={options.proprietarios} onCriado={criado('proprietario')} onChange={v => setForm(f => ({ ...f, proprietarioId: v }))} />}
        {step.id === 'vinculos' && <VinculoPessoa papel="operador" value={form.operadorId} lista={options.operadores} onCriado={criado('operador')} onChange={v => setForm(f => ({ ...f, operadorId: v }))} />}
        {step.id === 'vinculos' && <VinculoParceiro value={form.parceiroId} lista={options.parceiros} onCriado={p => setOptions(o => ({ ...o, parceiros: [...o.parceiros, p] }))} onChange={v => setForm(f => ({ ...f, parceiroId: v }))} />}
        {step.fields.filter(def => !(terreno && ['peDireito','frenteImovel'].includes(def.k)) && !(form.categoria === 'terreno' && def.k === 'areaUtil')).map(def => (
          <Field key={def.k} def={def.k === 'categoria' ? { ...def, opcoes: SELECTS.categoria.filter(([k]) => ehTerreno(k) === terrenoInicial) } : def} value={form[def.k]} options={options}
            onChange={v => setForm(f => ({ ...f, [def.k]: v }))} />
        ))}
        {step.id === 'endereco' && <div className="wz-field wz-full">
          <label htmlFor="wz-coordenadas">Coordenadas do ponto (opcional, recomendado)</label>
          <input id="wz-coordenadas" value={form.coordenadas ?? ''} onChange={e => setForm(f => ({ ...f, coordenadas: e.target.value }))} placeholder="Ex.: -22.90680, -43.17290" pattern={PADRAO_COORDENADAS} title="Cole as coordenadas como o Google Maps copia: -22.90680, -43.17290" inputMode="decimal" autoComplete="off" />
          <small>{coordInvalida ? 'Formato inválido ou fora do intervalo. Use latitude e longitude, como: -22.90680, -43.17290.' : coord ? 'Mapa e QR code da apresentação usarão exatamente este ponto.' : 'No Google Maps, clique com o botão direito no ponto do imóvel e clique nos números que aparecem para copiá-los. Sem isso, o mapa usa o endereço e pode ficar aproximado.'}</small>
        </div>}
        {step.id === 'endereco' && <div className="wz-field wz-full">
          <label>Ponto no mapa</label>
          <MapaPonto form={form} ponto={coord} onPonto={v => setForm(f => ({ ...f, coordenadas: v }))} />
        </div>}
        {step.id === 'endereco' && <div className="wz-field wz-full">
          <label>Link do Google Maps</label>
          {mapa
            ? <a className="wz-link" href={mapa} target="_blank" rel="noopener noreferrer">Conferir a localização no Google Maps <ArrowSquareOut size={13} /></a>
            : <small>Preencha o endereço: o link é gerado automaticamente.</small>}
          <small>{mapaManual
            ? <>Este imóvel usa um link colado manualmente. <button type="button" className="wz-link" onClick={() => setForm(f => ({ ...f, googleMapsUrl: '' }))}>Gerar pelo endereço</button></>
            : `Gerado ${coord ? 'pelas coordenadas' : 'pelo endereço'} e salvo junto com o cadastro; acompanha as alterações.`}</small>
        </div>}
      </div>,
    })),
    { id: 'fotos', title: 'Fotos', subtitle: 'Capa e galeria', heading: 'Fotos do imóvel', description: 'A capa aparece na lista, no detalhe e na apresentação. As demais formam a galeria pública.',
      content: <PhotoUploader items={itensFoto.map(f => ({ ...f, capa: f.key === capaKey }))} onCover={setCapa} onRemove={removerFoto}
        onAdd={files => setPendentes(list => [...list, ...files.map(file => ({ key: `p:${seq.current++}`, file, src: URL.createObjectURL(file) }))])}
        hint="JPEG, PNG ou WebP até 15 MB. As fotos são enviadas quando você salvar o cadastro." /> },
    { id: 'revisao', title: 'Revisão', subtitle: 'Conferir e salvar', heading: 'Revisar cadastro', description: 'Confira os dados antes de salvar o imóvel.',
      content: ({ goToStep }) => <WizardReview
        title={terreno ? (form.codigo ? `Terreno ${form.codigo}` : 'Novo terreno') : form.codigo ? `Imóvel ${form.codigo}` : 'Novo imóvel'}
        description="Após salvar, você poderá adicionar documentos e gerar a apresentação pública."
        onEdit={goToStep}
        sections={[
          { title: 'Identificação', items: [['Código', form.codigo], ['Título', form.titulo], ['Tipo', TIPOS_IMOVEL[form.tipo]], ['Categoria', CATEGORIAS[form.categoria] || form.categoria], ['Status', STATUS[form.status] || form.status]] },
          { title: 'Endereço', items: [['Logradouro', [form.endereco, form.numero].filter(Boolean).join(', ')], ['Bairro', form.bairro], ['Cidade/UF', [form.cidade, form.uf].filter(Boolean).join(' / ')], ['CEP', form.cep], ['Coordenadas', coord ? `${coord.lat}, ${coord.lon}` : '']] },
          { title: 'Dimensões', items: terreno ? [...Object.entries(camposTerreno).map(([k, [nome]]) => [nome, medida(k === "areaRemanescente" ? remanescente(form) : form[k])]), ...(form.categoria === 'terreno_galpao' ? [['Área útil (m²)', medida(form.areaUtil)]] : [])] : [['ABL', form.areaTotal && `${medida(form.areaTotal)} m²`], ['Área útil', form.areaUtil && `${medida(form.areaUtil)} m²`], ['Áreas', form.areas.filter(a => a.nome.trim() && a.area !== '').map(a => `${a.nome.trim()}: ${medida(a.area)} m²`).join(' · ')], ['Pé direito', form.peDireito && `${medida(form.peDireito)} mts`], ['Frente', form.frenteImovel && `${medida(form.frenteImovel)} mts`], ['Vagas', form.vagas], ['Acessibilidade', form.acessibilidade], ['Infraestrutura', form.infraestrutura], ['Restrições', form.restricoesUso]] },
          { title: 'Termos', items: [['CDU', form.cdu && `R$ ${fmtNum(form.cdu)}`], ['Aluguel', form.aluguel && `R$ ${fmtNum(form.aluguel)}`], ['IPTU', form.iptu && `R$ ${fmtNum(form.iptu)}`], ['Condomínio', form.condominio && `R$ ${fmtNum(form.condominio)}`], ['Carência (meses)', form.carenciaMeses], ['Preço de venda', form.precoVenda && `R$ ${fmtNum(form.precoVenda)}`], ['Contrato', form.periodoContrato]] },
          { title: 'Vínculos', items: [['Proprietário', propNome], ['Operador do ponto', operNome], ['Executivo comercial', parcNome], ['Descrição', form.descricao], ['Observações na apresentação', form.observacoes]] },
          { title: 'Fotos', items: [['Fotos', itensFoto.length ? `${itensFoto.length} ${itensFoto.length === 1 ? 'foto' : 'fotos'}${pendentes.length ? ` (${pendentes.length} a enviar)` : ''}` : '']] },
        ]} /> },
  ];

  // Fotos são sincronizadas depois que o imóvel existe: remove, envia e define a capa.
  async function salvarFotos(rota, originais) {
    const mantidas = new Set(fotos.map(f => f.id));
    for (const f of originais.filter(o => !mantidas.has(o.id))) await api(`${rota}/fotos/${f.id}`, { method: 'DELETE' });
    const criadas = await enviarFotos(rota, pendentes.map(p => p.file));
    const enviadas = pendentes.map((p, n) => ({ key: p.key, id: criadas[n]?.id }));
    pendentes.forEach(p => URL.revokeObjectURL(p.src));
    setPendentes([]);
    const capaId = capaKey?.startsWith('e:') ? +capaKey.slice(2) : enviadas.find(e => e.key === capaKey)?.id;
    if (capaId) await api(`${rota}/fotos/${capaId}/principal`, { method: 'POST' });
  }

  async function submit() {
    if (codigo && !form.id) return;
    setSaving(true); setErr('');
    try {
      const ponto = lerCoordenadas(form.coordenadas);
      const payload = {
        ...form,
        ...(terreno ? { areaUtil: form.categoria === 'terreno' ? null : form.areaUtil, areas: [], peDireito: null } : {}),
        latitude: ponto ? ponto.lat : null,
        longitude: ponto ? ponto.lon : null,
        proprietarioId: form.proprietarioId === '' ? null : form.proprietarioId,
        operadorId: form.operadorId === '' ? null : form.operadorId,
        parceiroId: form.parceiroId === '' ? null : form.parceiroId,
      };
      // Se as fotos falharem depois de criar o imóvel, tentar de novo atualiza em vez de duplicar
      const saved = salvo.current
        ? await api(salvo.current, { method: 'PUT', body: JSON.stringify(payload) })
        : await api(base, { method: 'POST', body: JSON.stringify(payload) });
      salvo.current = caminhoAtivo(saved);
      const originais = codigo ? (await api(salvo.current)).fotos : [];
      await salvarFotos(salvo.current, originais);
      nav(salvo.current, { replace: true });
      // Clientes que combinam com o imóvel: o aviso não atrasa nem impede o salvamento; a lista fica no detalhe
      api(`${salvo.current}/clientes-compativeis`)
        .then(r => { const texto = avisoClientes(r); if (texto) avisar(texto, { duracao: 9000 }); })
        .catch(() => {});
    } catch (e) { setErr(e.message); setSaving(false); throw e; }
  }

  return <FormWizard
    icon={Buildings}
    title={terreno ? (codigo ? 'Editar terreno' : 'Novo terreno') : codigo ? 'Editar imóvel' : 'Novo imóvel'}
    subtitle={codigo ? `Atualizando ${form.codigo || 'cadastro'}` : 'Cadastro de ponto comercial'}
    steps={steps} onClose={close} onSubmit={submit}
    finishLabel={codigo ? 'Salvar alterações' : terreno ? 'Cadastrar terreno' : 'Cadastrar imóvel'}
    loading={loading} submitting={saving} error={err} />;
}
