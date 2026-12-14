import { Eye, EyeOff, ScanQrCode } from 'lucide-react';
import { type InputHTMLAttributes, useRef, useState } from 'react';
import { Button, ErrorNote, INPUT } from '../../components/ui.tsx';
import { readQr } from './qr.ts';
import { parseTotp } from './totp.ts';

/** A setup key, typed or read from a QR code. On a phone the picker offers the camera. */
export function TotpInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const input = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [shown, setShown] = useState(false);
  const [error, setError] = useState('');

  const read = async (file: File | undefined) => {
    if (!file || !input.current) return;
    const text = await readQr(file).catch(() => null);
    const uri = text && parseTotp(text);
    if (!uri) {
      return setError(
        text
          ? 'This QR code is not for one-time codes.'
          : 'No QR code found. Use a sharper or closer picture.',
      );
    }
    setError('');
    // The way React notices a value that was not typed.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
      input.current,
      uri,
    );
    input.current.dispatchEvent(new Event('input', { bubbles: true }));
  };

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <input
          ref={input}
          type="text"
          maxLength={10_000}
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          className={`${INPUT} min-w-40 flex-1 font-mono ${shown ? '' : 'masked'}`}
          {...props}
        />
        <Button
          variant="secondary"
          aria-label={shown ? 'Hide setup key' : 'Show setup key'}
          onClick={() => setShown(!shown)}
        >
          {shown ? <EyeOff size={18} /> : <Eye size={18} />}
        </Button>
        <Button variant="secondary" onClick={() => picker.current?.click()}>
          <ScanQrCode aria-hidden="true" size={18} /> Read QR code
        </Button>
        <input
          ref={picker}
          type="file"
          accept="image/*"
          aria-label="Picture of a QR code"
          hidden
          onChange={(event) => {
            void read(event.target.files?.[0]);
            event.target.value = ''; // so the same picture can be chosen again
          }}
        />
      </div>
      <ErrorNote>{error}</ErrorNote>
    </>
  );
}
