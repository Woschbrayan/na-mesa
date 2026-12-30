import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import './estilo.css';
import './chat.css';
import './toque.css';
import './movimento.css';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import { Cardapio } from './cliente/Cardapio';
import { Inicio } from './cliente/Inicio';
import { MeuPedido } from './cliente/MeuPedido';
import { MeusDados } from './cliente/MeusDados';
import { Movimento } from './movimento';
import { Carregando, PaginaErro } from './pecas';

// O cliente na praia não baixa o código do painel.
const Chat = lazy(() => import('./cliente/Chat'));
const Painel = lazy(() => import('./painel/Painel'));
const Admin = lazy(() => import('./painel/Admin'));
const ParaRestaurantes = lazy(() => import('./paginas/ParaRestaurantes'));
const Privacidade = lazy(() => import('./paginas/Legal').then((m) => ({ default: m.Privacidade })));
const Termos = lazy(() => import('./paginas/Legal').then((m) => ({ default: m.Termos })));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Suspense fallback={<Carregando />}>
        <Routes>
          <Route path="/" element={<Inicio />} />
          <Route path="/r/:slug" element={<Cardapio />} />
          <Route path="/r/:slug/chat" element={<Chat />} />
          <Route path="/pedido/:id" element={<MeuPedido />} />
          <Route path="/meus-dados" element={<MeusDados />} />
          <Route path="/para-restaurantes" element={<ParaRestaurantes />} />
          <Route path="/privacidade" element={<Privacidade />} />
          <Route path="/termos" element={<Termos />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/painel/*" element={<Painel />} />
          <Route path="*" element={<PaginaErro erro={{ message: 'Página não encontrada.' }} />} />
        </Routes>
      </Suspense>
      <Movimento />
    </BrowserRouter>
  </StrictMode>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
