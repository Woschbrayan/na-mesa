import { ImagePlus } from 'lucide-react';
import { useState } from 'react';
import { api, useAcao } from '../api';
import { deuCerto, Espera } from '../movimento';
import { Aviso } from '../pecas';

const enviarFoto = async (rid: string, arq: File): Promise<string> => {
  const f = new FormData();
  f.append('foto', arq);
  return (await api('POST', `/painel/r/${rid}/fotos`, f)).url;
};

/** Quadradinho da lista: toque, escolha a foto e pronto. */
export function FotoRapida({ rid, id, nome, pronto, falhou }: { rid: string; id: string; nome: string; pronto: () => Promise<void>; falhou: (m: string) => void }) {
  const [enviando, setEnviando] = useState(false);
  return (
    <label className="sem-foto por-foto" title="Adicionar foto">{enviando ? <Espera tamanho={30} /> : <ImagePlus size={22} />}
      <input type="file" aria-label={`Adicionar foto de ${nome}`} accept="image/jpeg,image/png,image/webp" disabled={enviando} onChange={async (e) => {
        const arq = e.target.files?.[0];
        e.target.value = '';
        if (!arq) return;
        setEnviando(true);
        falhou('');
        try { await api('POST', `/painel/r/${rid}/itens/${id}/foto`, { foto_url: await enviarFoto(rid, arq) }); await pronto(); deuCerto(`Foto de ${nome} salva.`); }
        catch (x) { falhou(`${nome}: ${(x as Error).message}`); }
        setEnviando(false);
      }} /></label>
  );
}

export function Foto({ rid, url, mudar }: { rid: string; url: string | null; mudar: (u: string | null) => void }) {
  const acao = useAcao();
  return (
    <div className="foto">
      <label>{acao.ocupado ? <span><Espera tamanho={40} />Enviando foto</span> : url ? <img src={url} alt="Foto atual" /> : <span><ImagePlus size={26} />Adicionar foto</span>}
        <input type="file" accept="image/jpeg,image/png,image/webp" disabled={acao.ocupado} onChange={(e) => {
          const arq = e.target.files?.[0];
          e.target.value = '';
          if (arq) acao.fazer(async () => mudar(await enviarFoto(rid, arq)));
        }} /></label>
      {!acao.ocupado && url && <p className="apoio">Toque na foto para trocar. <button type="button" className="botao texto" onClick={() => mudar(null)}>Remover</button></p>}
      <Aviso>{acao.erro}</Aviso>
    </div>
  );
}
