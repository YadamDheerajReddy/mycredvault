import { Download, Eye, Paperclip, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ConfirmDialog, Dialog } from '../../components/Dialog.tsx';
import { showToast } from '../../components/toast.tsx';
import { Button, ErrorNote, IconButton } from '../../components/ui.tsx';
import { download } from '../../lib/download.ts';
import { messageOf } from '../../lib/errors.ts';
import { withStepUp } from '../auth/vault-session.ts';
import { attach, type Attachment, fetchFile, listFiles, removeFile } from './files.ts';

/** Pictures that a browser shows without running anything in them. So no SVG. */
const PICTURES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']);

const sizeOf = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

type Props = { itemId: string; ids: string[]; readOnly: boolean };

export function Attachments({ itemId, ids, readOnly }: Props) {
  const picker = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<Attachment[] | null>(null);
  const [job, setJob] = useState<{ text: string; fraction: number } | null>(null);
  const [preview, setPreview] = useState<{ name: string; url: string } | null>(null);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const [error, setError] = useState('');

  const key = ids.join();
  useEffect(() => {
    if (!key) return;
    let current = true;
    listFiles(itemId).then(
      (list) => current && setFiles(list),
      (failure: unknown) => current && setError(messageOf(failure)),
    );
    return () => {
      current = false;
    };
  }, [itemId, key]);
  // The decrypted picture must not outlive the page or an unlocked vault.
  useEffect(() => () => (preview ? URL.revokeObjectURL(preview.url) : undefined), [preview]);

  const listed = ids.length > 0 ? files : [];
  const missing = listed ? ids.filter((id) => !listed.some((file) => file.id === id)) : [];

  const run = async (text: string, action: (onProgress: (f: number) => void) => Promise<void>) => {
    setError('');
    setJob({ text, fraction: 0 });
    try {
      await action((fraction) => setJob({ text, fraction }));
    } catch (failure) {
      setError(messageOf(failure));
    }
    setJob(null);
  };
  const add = (file: File | undefined) =>
    file &&
    run(`Encrypting and uploading ${file.name}`, async (onProgress) => {
      await attach(itemId, file, onProgress);
      showToast('File attached');
    });
  const open = (file: Attachment, show: boolean) =>
    run(`Downloading ${file.meta.name}`, async (onProgress) => {
      const blob = await fetchFile(file, onProgress);
      const { name, type } = file.meta;
      if (show) setPreview({ name, url: URL.createObjectURL(blob.slice(0, blob.size, type)) });
      else download(blob, name);
    });

  if (readOnly && ids.length === 0) return null;
  return (
    <section aria-label="Files" className="flex flex-col gap-3">
      {(ids.length > 0 || job) && <h2 className="font-semibold">Files</h2>}
      {listed && listed.length + missing.length > 0 && (
        <ul className="card divide-y divide-line">
          {listed.map((file) => {
            const { name, size, type } = file.meta;
            return (
              <li key={file.id} className="flex items-center gap-2 py-1.5 pr-2 pl-4">
                <Paperclip aria-hidden="true" size={18} className="shrink-0 text-fg-secondary" />
                <p className="min-w-0 flex-1 pl-1">
                  <span className="block truncate font-medium">{name}</span>
                  <span className="small block text-fg-secondary">{sizeOf(size)}</span>
                </p>
                {PICTURES.has(type) && (
                  <IconButton
                    label={`View ${name}`}
                    disabled={job !== null}
                    onClick={() => void open(file, true)}
                  >
                    <Eye aria-hidden="true" size={18} />
                  </IconButton>
                )}
                <IconButton
                  label={`Download ${name}`}
                  disabled={job !== null}
                  onClick={() => void open(file, false)}
                >
                  <Download aria-hidden="true" size={18} />
                </IconButton>
                {!readOnly && (
                  <IconButton
                    label={`Delete ${name}`}
                    disabled={job !== null}
                    onClick={() => setRemoving({ id: file.id, name })}
                  >
                    <Trash2 aria-hidden="true" size={18} />
                  </IconButton>
                )}
              </li>
            );
          })}
          {missing.map((id) => (
            <li key={id} className="flex items-center gap-2 py-1.5 pr-2 pl-4">
              <p className="flex-1 text-danger">A file is missing on the server or was changed.</p>
              {!readOnly && (
                <IconButton
                  label="Remove the missing file"
                  onClick={() => setRemoving({ id, name: 'the missing file' })}
                >
                  <Trash2 aria-hidden="true" size={18} />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {job && (
        <div className="flex flex-col gap-1.5">
          <p role="status" className="small truncate text-fg-secondary">
            {job.text}
          </p>
          <progress
            aria-label={job.text}
            value={job.fraction}
            className="h-1.5 w-full overflow-hidden rounded-full accent-accent"
          />
        </div>
      )}
      <ErrorNote>{error}</ErrorNote>
      {!readOnly && (
        <Button
          variant="secondary"
          className="self-start"
          disabled={job !== null}
          onClick={() => picker.current?.click()}
        >
          <Paperclip aria-hidden="true" size={18} /> Attach a file
        </Button>
      )}
      <input
        ref={picker}
        type="file"
        hidden
        aria-label="File to attach"
        onChange={(event) => {
          void add(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      {preview && (
        <Dialog title={preview.name} wide onClose={() => setPreview(null)}>
          <img src={preview.url} alt={preview.name} className="max-h-[60dvh] object-contain" />
          <Button variant="secondary" className="self-end" onClick={() => setPreview(null)}>
            Close
          </Button>
        </Dialog>
      )}
      {removing && (
        <ConfirmDialog
          title={`Delete ${removing.name}?`}
          action="Delete file"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await withStepUp(() => removeFile(itemId, removing.id));
            setRemoving(null);
            showToast('File deleted');
          }}
        >
          It is deleted from the server at once and cannot be brought back. You may need to confirm
          with your passkey.
        </ConfirmDialog>
      )}
    </section>
  );
}
