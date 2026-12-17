import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/montserrat/600.css';
import '@fontsource/montserrat/700.css';
import '@fontsource/cormorant-garamond/500.css';
import '@fontsource/cormorant-garamond/500-italic.css';
import './tourflow/icones-lucide.css';
import './styles.css';
import { getToken } from './lib/api';
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Imoveis from './pages/Imoveis';
import ImovelWizard from './pages/ImovelWizard';
import ImovelDetalhe from './pages/ImovelDetalhe';
import Empresas from './pages/Empresas';
import EmpresaWizard from './pages/EmpresaWizard';
import Proprietarios from './pages/Proprietarios';
import Parceiros from './pages/Parceiros';
import Leads from './pages/Leads';
import Oportunidades from './pages/Oportunidades';
import Financeiro from './pages/Financeiro';
import Inteligencia from './pages/Inteligencia';
import Configuracoes from './pages/Configuracoes';
import Perfil from './pages/Perfil';
import Usuarios from './pages/Usuarios';

import Glossario from './pages/Glossario';
import Benchmark from './pages/Benchmark';
import ModelosContrato from './pages/ModelosContrato';

const Private = ({ children }) => getToken() ? children : <Navigate to="/login" />;

function App() {
  const location = useLocation();
  const background = location.state?.backgroundLocation;
  return <>
    <Routes location={background || location}>
      <Route path="/login" element={<Login />} />
      <Route path="/" element={<Private><Layout /></Private>}>
        <Route index element={<Dashboard />} />
        <Route path="imoveis" element={<Imoveis />} />
        <Route path="terrenos" element={<Imoveis key="terrenos" terrenos />} />
        <Route path="imoveis/novo/cadastro" element={<ImovelWizard key={location.pathname} />} />
        <Route path="terrenos/novo/cadastro" element={<ImovelWizard key={location.pathname} terrenoInicial />} />
        <Route path="imoveis/:codigo" element={<ImovelDetalhe key={location.pathname} />} />
        <Route path="terrenos/:codigo" element={<ImovelDetalhe key={location.pathname} />} />
        <Route path="imoveis/:codigo/editar" element={<ImovelWizard key={location.pathname} />} />
        <Route path="terrenos/:codigo/editar" element={<ImovelWizard key={location.pathname} terrenoInicial />} />
        <Route path="demandas/*" element={<Navigate to="/" replace />} />
        {/* Módulos removidos: links antigos voltam ao início */}
        <Route path="diretrizes" element={<Navigate to="/" replace />} />
        <Route path="benchmark" element={<Benchmark />} />
        <Route path="modelos-contratos" element={<ModelosContrato />} />
        <Route path="glossario" element={<Glossario />} />
        <Route path="propostas" element={<Navigate to="/" replace />} />
        <Route path="institucional" element={<Navigate to="/" replace />} />
        <Route path="empresas" element={<Empresas />} />
        <Route path="empresas/nova" element={<EmpresaWizard />} />
        <Route path="empresas/:id/editar" element={<EmpresaWizard />} />
        <Route path="proprietarios" element={<Proprietarios />} />
        <Route path="executivos-comerciais" element={<Parceiros />} />
        <Route path="parceiros" element={<Navigate to="/executivos-comerciais" replace />} />
        <Route path="leads" element={<Leads />} />
        <Route path="oportunidades" element={<Oportunidades />} />
        <Route path="financeiro" element={<Financeiro />} />
        <Route path="documentos" element={<Navigate to="/" replace />} />
        <Route path="inteligencia" element={<Inteligencia />} />
        <Route path="configuracoes" element={<Configuracoes />} />
        <Route path="perfil" element={<Perfil />} />
        <Route path="usuarios" element={<Usuarios />} />
      </Route>
      <Route path="*" element={<Navigate to="/" />} />
    </Routes>
    {background && <Routes>
      <Route path="/imoveis/novo/cadastro" element={<Private><ImovelWizard key={location.pathname} /></Private>} />
      <Route path="/terrenos/novo/cadastro" element={<Private><ImovelWizard key={location.pathname} terrenoInicial /></Private>} />
      <Route path="/imoveis/:codigo/editar" element={<Private><ImovelWizard key={location.pathname} /></Private>} />
      <Route path="/terrenos/:codigo/editar" element={<Private><ImovelWizard key={location.pathname} terrenoInicial /></Private>} />
      <Route path="/empresas/nova" element={<Private><EmpresaWizard /></Private>} />
      <Route path="/empresas/:id/editar" element={<Private><EmpresaWizard /></Private>} />
    </Routes>}
  </>;
}

createRoot(document.getElementById('root')).render(
  <BrowserRouter><App /></BrowserRouter>
);
