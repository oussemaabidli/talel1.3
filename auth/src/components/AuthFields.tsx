import { useEffect, useId, useRef, useState, type ClipboardEvent, type InputHTMLAttributes, type KeyboardEvent } from 'react';
import { ClockIcon, EyeIcon, EyeOffIcon } from './Icons';

type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  label: string;
  hint?: string;
};

export function PasswordInput({ label, hint, id, className, ...rest }: PasswordInputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const [visible, setVisible] = useState(false);

  return (
    <div className="field-group">
      <label htmlFor={inputId} className="field-label">
        {label}
      </label>
      <div className="input-wrap">
        <input
          id={inputId}
          type={visible ? 'text' : 'password'}
          className={`field-input has-toggle${className ? ` ${className}` : ''}`}
          {...rest}
        />
        <button
          type="button"
          className="password-toggle"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? "Masquer le mot de passe" : "Afficher le mot de passe"}
          aria-pressed={visible}
        >
          {visible ? <EyeOffIcon width={18} height={18} /> : <EyeIcon width={18} height={18} />}
        </button>
      </div>
      {hint && <p className="field-hint">{hint}</p>}
    </div>
  );
}

type OtpCodeInputProps = {
  name?: string;
  label?: string;
  required?: boolean;
  resetSignal?: number | string;
};

export function OtpCodeInput({ name = 'code', label = 'Code de vérification', required = true, resetSignal }: OtpCodeInputProps) {
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);
  const groupId = useId();

  useEffect(() => {
    setDigits(['', '', '', '', '', '']);
  }, [resetSignal]);

  const combined = digits.join('');

  function updateDigit(index: number, rawValue: string) {
    const cleaned = rawValue.replace(/\D/g, '');
    if (!cleaned) {
      setDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }

    if (cleaned.length > 1) {
      const next = [...digits];
      for (let offset = 0; offset < cleaned.length && index + offset < 6; offset += 1) {
        next[index + offset] = cleaned[offset] ?? '';
      }
      setDigits(next);
      const focusTarget = Math.min(5, index + cleaned.length);
      inputsRef.current[focusTarget]?.focus();
      return;
    }

    setDigits((prev) => {
      const next = [...prev];
      next[index] = cleaned;
      return next;
    });
    if (index < 5) {
      inputsRef.current[index + 1]?.focus();
    }
  }

  function handleKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Backspace' && !digits[index] && index > 0) {
      event.preventDefault();
      setDigits((prev) => {
        const next = [...prev];
        next[index - 1] = '';
        return next;
      });
      inputsRef.current[index - 1]?.focus();
    } else if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault();
      inputsRef.current[index - 1]?.focus();
    } else if (event.key === 'ArrowRight' && index < 5) {
      event.preventDefault();
      inputsRef.current[index + 1]?.focus();
    }
  }

  function handlePaste(event: ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    event.preventDefault();
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i += 1) {
      next[i] = pasted[i] ?? '';
    }
    setDigits(next);
    inputsRef.current[Math.min(5, pasted.length)]?.focus();
  }

  return (
    <div className="field-group">
      <span id={groupId} className="field-label">
        {label}
      </span>
      <input
        type="text"
        name={name}
        value={combined}
        onChange={() => undefined}
        required={required}
        pattern="[0-9]{6}"
        tabIndex={-1}
        aria-hidden="true"
        className="otp-hidden-input"
      />
      <div className="otp-grid" role="group" aria-labelledby={groupId}>
        {digits.map((digit, index) => (
          <input
            key={index}
            ref={(el) => { inputsRef.current[index] = el; }}
            type="text"
            inputMode="numeric"
            autoComplete={index === 0 ? 'one-time-code' : 'off'}
            maxLength={6}
            aria-label={`Chiffre ${index + 1} sur 6`}
            className="otp-box"
            value={digit}
            onChange={(event) => updateDigit(index, event.target.value)}
            onKeyDown={(event) => handleKeyDown(index, event)}
            onPaste={handlePaste}
          />
        ))}
      </div>
    </div>
  );
}

export function CodeExpiryTimer({ resetKey, initialSeconds = 300 }: { resetKey: string | number; initialSeconds?: number }) {
  const [secondsLeft, setSecondsLeft] = useState(initialSeconds);

  useEffect(() => {
    setSecondsLeft(initialSeconds);
  }, [resetKey, initialSeconds]);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [secondsLeft > 0]);

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');

  return (
    <span className="otp-timer">
      <ClockIcon width={14} height={14} />
      {secondsLeft > 0 ? (
        <>{"Le code expire dans"} <strong>{mins}:{secs}</strong></>
      ) : (
        <strong>{"Le code a peut-être expiré"}</strong>
      )}
    </span>
  );
}
