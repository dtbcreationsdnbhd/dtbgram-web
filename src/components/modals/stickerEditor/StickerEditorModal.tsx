import { memo, useLayoutEffect, useRef, useState } from '../../../lib/teact/teact';
// import { getActions } from '../../../global';

type StickerSetOption = {
  id: string;
  accessHash: string;
  title: string;
};

import { cutOutImage } from '../../../util/stickerCutout/cutout';

import useLang from '../../../hooks/useLang';
import useLastCallback from '../../../hooks/useLastCallback';

import Button from '../../ui/Button';
import InputText from '../../ui/InputText';
import Loading from '../../ui/Loading';
import MediaEditor from '../../ui/mediaEditor/MediaEditor';
import Modal from '../../ui/Modal';

import styles from './StickerEditorModal.module.scss';

type OwnProps = {
  isOpen: boolean;
  stickerSets?: StickerSetOption[];
  onClose: NoneToVoidFunction;
};

type Step = 'choose' | 'edit' | 'refine' | 'details';
type BrushTool = 'eraser' | 'restore';

const STICKER_SIDE = 512;
const BRUSH_RADIUS = 18;
const SOURCE_LIMIT = 1024;

const StickerEditorModal = ({ isOpen, stickerSets, onClose }: OwnProps) => {
  // const { createCustomSticker } = getActions();
  const lang = useLang();

  const fileInputRef = useRef<HTMLInputElement>();
  const canvasRef = useRef<HTMLCanvasElement>();
  const sourceCanvasRef = useRef<HTMLCanvasElement>();
  const pendingCanvasRef = useRef<HTMLCanvasElement>();
  const didSaveEditorRef = useRef(false);
  const imageUrlRef = useRef<string>();

  const [step, setStep] = useState<Step>('choose');
  const [imageUrl, setImageUrl] = useState<string>();
  const [tool, setTool] = useState<BrushTool>('eraser');
  const [isCuttingOut, setIsCuttingOut] = useState(false);
  const [cutoutError, setCutoutError] = useState<string>();
  const [title, setTitle] = useState('');
  const [shortName, setShortName] = useState('');
  const [emoji, setEmoji] = useState('😀');
  const [stickerSetId, setStickerSetId] = useState('');
  const [previewVersion, setPreviewVersion] = useState(0);

  const reset = useLastCallback(() => {
    if (imageUrlRef.current) {
      URL.revokeObjectURL(imageUrlRef.current);
      imageUrlRef.current = undefined;
    }
    setImageUrl(undefined);
    setStep('choose');
    setTool('eraser');
    setIsCuttingOut(false);
    setCutoutError(undefined);
    setTitle('');
    setShortName('');
    setEmoji('😀');
    setStickerSetId('');
  });

  const handleClose = useLastCallback(() => {
    reset();
    onClose();
  });

  const handleFileChange = useLastCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (imageUrlRef.current) {
      URL.revokeObjectURL(imageUrlRef.current);
    }
    const url = URL.createObjectURL(file);
    imageUrlRef.current = url;
    setImageUrl(url);
    setStep('edit');
  });

  const queuePreview = useLastCallback((source: HTMLCanvasElement) => {
    pendingCanvasRef.current = source;
    setPreviewVersion((version) => version + 1);
  });

  useLayoutEffect(() => {
    if (step !== 'refine') return;

    const source = pendingCanvasRef.current;
    const canvas = canvasRef.current;
    if (!source || !canvas) return;

    canvas.width = source.width;
    canvas.height = source.height;
    canvas.getContext('2d')?.drawImage(source, 0, 0);
    const copy = document.createElement('canvas');
    copy.width = source.width;
    copy.height = source.height;
    copy.getContext('2d')?.drawImage(source, 0, 0);
    sourceCanvasRef.current = copy;
  }, [isCuttingOut, previewVersion, step]);

  const handleEditorSave = useLastCallback(async (file: File) => {
    didSaveEditorRef.current = true;
    setStep('refine');
    setIsCuttingOut(true);
    setCutoutError(undefined);

    try {
      const image = await loadImage(file);
      const fitted = fitImage(image);
      const cutout = await cutOutImage(fitted, fitted.width, fitted.height);
      queuePreview(cutout);
    } catch {
      setCutoutError(lang('StickerCutoutFailed'));
      try {
        const image = await loadImage(file);
        queuePreview(fitImage(image));
      } catch {
        setStep('choose');
      }
    } finally {
      setIsCuttingOut(false);
    }
  });

  const handleEditorClose = useLastCallback(() => {
    if (didSaveEditorRef.current) {
      didSaveEditorRef.current = false;
      return;
    }
    setStep('choose');
  });

  const paint = useLastCallback((event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!event.buttons && event.type !== 'pointerdown') return;

    const canvas = canvasRef.current;
    const source = sourceCanvasRef.current;
    if (!canvas || !source) return;

    const rect = canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) * canvas.width) / rect.width;
    const y = ((event.clientY - rect.top) * canvas.height) / rect.height;
    const context = canvas.getContext('2d');
    if (!context) return;

    if (tool === 'eraser') {
      context.save();
      context.globalCompositeOperation = 'destination-out';
      context.beginPath();
      context.arc(x, y, BRUSH_RADIUS, 0, Math.PI * 2);
      context.fill();
      context.restore();
      return;
    }

    const radius = BRUSH_RADIUS;
    const left = Math.max(0, Math.floor(x - radius));
    const top = Math.max(0, Math.floor(y - radius));
    const size = radius * 2;
    const patch = source.getContext('2d')?.getImageData(left, top, size, size);
    if (patch) {
      context.putImageData(patch, left, top);
    }
  });

  const handleCreate = useLastCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas || !emoji.trim()) return;

    const file = await exportSticker(canvas);
    const selectedSet = stickerSets?.find((set) => set.id === stickerSetId);
    // createCustomSticker({
    //   title: title.trim() || lang('CreateSticker'),
    //   shortName: shortName.trim(),
    //   emoji: emoji.trim(),
    //   file,
    //   stickerSetId: selectedSet?.id,
    //   accessHash: selectedSet?.accessHash,
    // });
    void file;
    void selectedSet;
    handleClose();
  });

  return (
    <>
      <Modal
        isOpen={isOpen && step !== 'edit'}
        title={lang('CreateSticker')}
        hasCloseButton
        onClose={handleClose}
      >
        {step === 'choose' && (
          <div className={styles.actions}>
            <Button color="primary" onClick={() => fileInputRef.current?.click()}>
              {lang('StickerChooseImage')}
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={handleFileChange}
            />
          </div>
        )}
        {step === 'refine' && (
          <>
            {isCuttingOut && <Loading />}
            {cutoutError && <p className={styles.status}>{cutoutError}</p>}
            <canvas
              ref={canvasRef}
              className={styles.preview}
              onPointerDown={paint}
              onPointerMove={paint}
            />
            <div className={styles.tools}>
              <Button
                color={tool === 'eraser' ? 'primary' : 'translucent'}
                size="smaller"
                onClick={() => setTool('eraser')}
              >
                {lang('StickerEraser')}
              </Button>
              <Button
                color={tool === 'restore' ? 'primary' : 'translucent'}
                size="smaller"
                onClick={() => setTool('restore')}
              >
                {lang('StickerRestore')}
              </Button>
            </div>
            <div className={styles.actions}>
              <Button color="primary" disabled={isCuttingOut} onClick={() => setStep('details')}>
                {lang('StickerNext')}
              </Button>
            </div>
          </>
        )}
        {step === 'details' && (
          <>
            <InputText
              className={styles.field}
              value={title}
              label={lang('StickerTitle')}
              teactExperimentControlled
              onChange={(event) => setTitle(event.currentTarget.value)}
            />
            <InputText
              className={styles.field}
              value={shortName}
              label={lang('StickerShortName')}
              teactExperimentControlled
              onChange={(event) => setShortName(event.currentTarget.value)}
            />
            <InputText
              className={styles.field}
              value={emoji}
              label={lang('StickerEmoji')}
              teactExperimentControlled
              onChange={(event) => setEmoji(event.currentTarget.value)}
            />
            {Boolean(stickerSets?.length) && (
              <select
                className={styles.field}
                value={stickerSetId}
                onChange={(event) => setStickerSetId(event.currentTarget.value)}
              >
                <option value="">{lang('StickerNewSet')}</option>
                {stickerSets.map((set) => (
                  <option key={set.id} value={set.id}>{set.title}</option>
                ))}
              </select>
            )}
            <div className={styles.actions}>
              <Button color="primary" disabled={!emoji.trim()} onClick={handleCreate}>
                {lang('CreateSticker')}
              </Button>
            </div>
          </>
        )}
      </Modal>
      <MediaEditor
        isOpen={isOpen && step === 'edit' && Boolean(imageUrl)}
        imageUrl={imageUrl}
        mimeType="image/png"
        filename="sticker.png"
        onClose={handleEditorClose}
        onSave={handleEditorSave}
      />
    </>
  );
};

async function loadImage(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('image'));
      image.src = url;
    });
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function fitImage(image: HTMLImageElement) {
  const scale = Math.min(1, SOURCE_LIMIT / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function exportSticker(source: HTMLCanvasElement) {
  const canvas = document.createElement('canvas');
  canvas.width = STICKER_SIDE;
  canvas.height = STICKER_SIDE;
  const context = canvas.getContext('2d');
  if (!context) {
    return Promise.reject(new Error('export'));
  }

  const scale = Math.min(STICKER_SIDE / source.width, STICKER_SIDE / source.height);
  const width = source.width * scale;
  const height = source.height * scale;
  context.drawImage(
    source,
    (STICKER_SIDE - width) / 2,
    (STICKER_SIDE - height) / 2,
    width,
    height,
  );

  return new Promise<File>((resolve, reject) => {
    canvas.toBlob((webp) => {
      if (webp) {
        resolve(new File([webp], 'sticker.webp', { type: 'image/webp' }));
        return;
      }

      canvas.toBlob((png) => {
        if (!png) {
          reject(new Error('export'));
          return;
        }
        resolve(new File([png], 'sticker.png', { type: 'image/png' }));
      }, 'image/png');
    }, 'image/webp', 0.92);
  });
}

export default memo(StickerEditorModal);
