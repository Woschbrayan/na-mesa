import { TIPOS, type Tipo } from '../tipos';

export const EscolherTipo = ({ tipo, mudar }: { tipo: Tipo; mudar: (t: Tipo) => void }) => (
  <fieldset className="tipos"><legend>Tipo da casa</legend>
    {(Object.keys(TIPOS) as Tipo[]).map((t) => { const { nome, Icone } = TIPOS[t]; return <label key={t}><input type="radio" name="tipo" checked={t === tipo} onChange={() => mudar(t)} /><Icone size={24} /><span>{nome}</span></label>; })}
  </fieldset>
);
