import { Field } from './ui';

export interface FieldDef { key: string; label: string; type: 'text' | 'password' | 'number' | 'select' | 'boolean' | 'textarea'; placeholder?: string; required?: boolean; secret?: boolean; options?: string[]; help?: string }

export function DynamicFields({ fields, values, onChange }: { fields: FieldDef[]; values: Record<string, any>; onChange: (v: Record<string, any>) => void }) {
  const set = (k: string, v: unknown) => onChange({ ...values, [k]: v });
  return (
    <>
      {fields.map((f) => {
        const v = values[f.key] ?? '';
        if (f.type === 'boolean') {
          return <label key={f.key} className="row small" style={{ gridColumn: '1 / -1' }}><input type="checkbox" checked={!!values[f.key]} onChange={(e) => set(f.key, e.target.checked)} /> {f.label}{f.help && <span className="faint"> - {f.help}</span>}</label>;
        }
        return (
          <Field key={f.key} label={<>{f.label}{f.required && ' *'}</>} help={f.help} full={f.type === 'textarea' || f.type === 'password' || f.type === 'text'}>
            {f.type === 'textarea' ? <textarea value={v} onChange={(e) => set(f.key, e.target.value)} placeholder={f.placeholder} />
              : f.type === 'select' ? <select value={v} onChange={(e) => set(f.key, e.target.value)}>{(f.options ?? []).map((o) => <option key={o}>{o}</option>)}</select>
              : <input type={f.type === 'number' ? 'number' : f.type === 'password' ? 'password' : 'text'} value={v} placeholder={f.placeholder} autoComplete="off" onChange={(e) => set(f.key, f.type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)} />}
          </Field>
        );
      })}
    </>
  );
}
