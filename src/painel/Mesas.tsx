import { Printer } from 'lucide-react';
import { useState } from 'react';
import { api, useAcao, useDados } from '../api';
import { MARCA } from '../marca';
import { confirmar, deuCerto } from '../movimento';
import { Aviso, Campo, Carregando, Janela, Toldo } from '../pecas';

type Mesa = { id: string; nome: string; url: string; qr: string };

export function Mesas({ rid, nome }: { rid: string; nome: string }) {
  const base = `/painel/r/${rid}/mesas`;
  const { dados, erro, recarregar } = useDados<Mesa[]>(base);
  const [d, setD] = useState({ tipo: 'Mesa', de: 1, ate: 10 });
  const [aberta, setAberta] = useState<Mesa | null>(null);
  const acao = useAcao();
  if (!dados) return <Carregando erro={erro} tentar={recarregar} />;
  const mexer = async (m: string, rota: string, pergunta: Parameters<typeof confirmar>[0], certo: string) => { if (await confirmar(pergunta)) acao.fazer(async () => { await api(m, base + rota); setAberta(null); await recarregar(); }, certo); };
  return (
    <>
      <header className="titulo-painel nao-imprimir"><h1>Mesas e QR Codes</h1>{dados.length > 0 && <button className="botao pequeno" onClick={() => print()}><Printer size={18} />Imprimir todos</button>}</header>
      {dados[0]?.url.includes('//localhost') && <p className="faixa nao-imprimir">Estes QR Codes só abrem neste computador. Para testar com o celular, siga o passo “Testar no celular” do README.</p>}
      <form className="em-linha nao-imprimir" onSubmit={(e) => { e.preventDefault(); acao.fazer(async () => {
          const c = await api<{ criados: number; reativados: number; jaExistiam: number }>('POST', base, d);
          await recarregar();
          const partes = [c.criados && `${c.criados} ${c.criados === 1 ? 'lugar criado' : 'lugares criados'}`, c.reativados && `${c.reativados} ${c.reativados === 1 ? 'reativado' : 'reativados'}, com QR Code novo`].filter(Boolean);
          if (partes.length) deuCerto(`${partes.join(' e ')}.${c.jaExistiam ? ` ${c.jaExistiam} já ${c.jaExistiam === 1 ? 'existia' : 'existiam'}.` : ''}`);
          else acao.setErro(d.ate > d.de ? `${d.tipo} ${d.de} a ${d.ate} já existem.` : `${d.tipo} ${d.de} já existe.`);
        }); }}>
        <Campo rotulo="Tipo de lugar"><input required list="tipos" maxLength={20} value={d.tipo} onChange={(e) => setD({ ...d, tipo: e.target.value })} /><datalist id="tipos"><option>Mesa</option><option>Guarda-sol</option><option>Balcão</option></datalist></Campo>
        <Campo rotulo="Do número"><input required type="number" min={1} max={999} value={d.de} onChange={(e) => setD({ ...d, de: Number(e.target.value) })} /></Campo>
        <Campo rotulo="Até"><input required type="number" min={1} max={999} value={d.ate} onChange={(e) => setD({ ...d, ate: Number(e.target.value) })} /></Campo>
        <button className="botao" disabled={acao.ocupado} aria-busy={acao.ocupado}>Criar lugares</button>
      </form>
      <Aviso>{!aberta && acao.erro}</Aviso>
      {!dados.length && <p className="vazio">Crie os lugares para gerar um QR Code para cada um.</p>}
      <ul className="placas">{dados.map((m) => <li key={m.id}><button onClick={() => { acao.setErro(''); setAberta(m); }} aria-label={`Opções de ${m.nome}`}>
        <Toldo /><strong>{m.nome}</strong><div className="qr" dangerouslySetInnerHTML={{ __html: m.qr }} /><p>Aponte a câmera, peça e pague daqui</p><small>{nome} usa {MARCA}</small></button></li>)}</ul>
      {aberta && <Janela titulo={aberta.nome} fechar={() => setAberta(null)}>
        <p><a href={aberta.url} target="_blank" rel="noreferrer">Abrir como cliente nesta mesa</a></p>
        <p className="apoio">Gere um QR novo se a placa sumiu ou foi copiada. A placa impressa antiga para de funcionar.</p>
        <Aviso>{acao.erro}</Aviso>
        <div className="acoes"><button className="botao texto" onClick={() => mexer('DELETE', `/${aberta.id}`, { titulo: `Desativar ${aberta.nome}?`, texto: 'A placa impressa para de funcionar. Os pedidos já feitos continuam.', sim: 'Desativar', perigo: true }, `Lugar desativado: ${aberta.nome}.`)}>Desativar lugar</button><button className="botao" onClick={() => mexer('POST', `/${aberta.id}/novo-qr`, { titulo: `Gerar QR novo para ${aberta.nome}?`, texto: 'A placa que está na mesa para de funcionar na hora. Você vai precisar imprimir a nova.', sim: 'Gerar QR novo' }, 'QR novo pronto. Imprima e troque a placa.')}>Gerar QR novo</button></div>
      </Janela>}
    </>
  );
}
