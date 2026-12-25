import { useState } from 'react';

function stripTunisiaPrefix(value: string) {
  const trimmed = value.trim();
  if (trimmed.startsWith('+216')) return trimmed.slice(4).replace(/\D/g, '');
  if (trimmed.startsWith('00216')) return trimmed.slice(5).replace(/\D/g, '');
  return trimmed.replace(/\D/g, '');
}

function toInternational(value: string) {
  const national = stripTunisiaPrefix(value);
  return national ? `+216${national}` : '';
}

type TunisiaPhoneFieldProps = {
  id: string;
  name: string;
  label: string;
  required?: boolean;
  mode?: 'phone' | 'identifier';
  initialValue?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
};

export function TunisiaPhoneField({
  id,
  name,
  label,
  required = false,
  mode = 'phone',
  initialValue = '',
  onValueChange,
  placeholder,
  autoComplete,
}: TunisiaPhoneFieldProps) {
  const initialIsEmail = mode === 'identifier' && initialValue.includes('@');
  const [entry, setEntry] = useState(initialIsEmail ? initialValue : stripTunisiaPrefix(initialValue));
  const isEmail = mode === 'identifier' && entry.includes('@');
  const submittedValue = isEmail ? entry.trim() : toInternational(entry);

  function updateEntry(value: string) {
    if (mode === 'identifier' && /[a-z@]/i.test(value)) {
      setEntry(value);
      onValueChange?.(value.trim());
      return;
    }
    const national = stripTunisiaPrefix(value);
    setEntry(national);
    onValueChange?.(toInternational(national));
  }

  return (
    <div className="field-group">
      <label htmlFor={id} className="field-label">{label}</label>
      <div className="auth-phone-control">
        <input
          id={id}
          type={mode === 'identifier' ? 'text' : 'tel'}
          autoComplete={autoComplete ?? (mode === 'identifier' ? 'username' : 'tel-national')}
          inputMode={mode === 'identifier' ? undefined : 'tel'}
          required={required}
          maxLength={64}
          placeholder={placeholder ?? "Saisissez votre numéro"}
          className="field-input auth-phone-number"
          value={entry}
          onChange={(event) => updateEntry(event.target.value)}
        />
      </div>
      <input type="hidden" name={name} value={submittedValue} />
    </div>
  );
}
