import { shareImageFile } from '../shareImage';
import { notify } from '../feedback';
import { useRef, useState } from 'react';
import { FaArrowUp, FaArrowDown, FaArrowLeft, FaArrowRight, FaImage, FaTrash, FaShareAlt } from 'react-icons/fa';

const clamp = value => Math.min(50, Math.max(-50, Math.round(value)));
const centered = { x: 0, y: 0 };
const directions = [
  { label: 'left', x: -5, y: 0, icon: <FaArrowLeft /> },
  { label: 'up', x: 0, y: -5, icon: <FaArrowUp /> },
  { label: 'down', x: 0, y: 5, icon: <FaArrowDown /> },
  { label: 'right', x: 5, y: 0, icon: <FaArrowRight /> },
];

function ImagePreview({ image, size, position, onMove }) {
  const drag = useRef(null);
  const [preview, setPreview] = useState(null);
  const offset = preview || position;

  const start = event => {
    if (!event.isPrimary || event.button !== 0) return;
    const rect = event.currentTarget.querySelector('img').getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      id: event.pointerId, width: rect.width, height: rect.height,
      x: event.clientX, y: event.clientY, position
    };
  };

  // Store offsets as percentages of the image so the TV can use the same framing.
  const moved = event => {
    const from = drag.current;
    return {
      x: clamp(from.position.x + (event.clientX - from.x) * 100 / from.width),
      y: clamp(from.position.y + (event.clientY - from.y) * 100 / from.height),
    };
  };

  return (
    <div className="image-position">
      <p className="image-position-hint">Drag to move the image on TV</p>
      <div className="image-preview" aria-label="Drag image to reposition on TV"
        onPointerDown={start}
        onPointerMove={event => {
          if (drag.current?.id === event.pointerId) setPreview(moved(event));
        }}
        onPointerUp={event => {
          if (drag.current?.id !== event.pointerId) return;
          onMove(moved(event));
          drag.current = null;
          setPreview(null);
        }}
        onLostPointerCapture={event => {
          if (drag.current?.id !== event.pointerId) return;
          drag.current = null;
          setPreview(null);
        }}>
        <img src={image.dataUrl} alt={image.name} className={size === "auto" ? "fit" : ""} draggable={false}
          style={{
            width: size === 'auto' ? 'auto' : `${size}%`,
            transform: `translate(${offset.x}%, ${offset.y}%)`,
          }} />
      </div>
      <div className="image-position-controls">
        {directions.map(({ label, x, y, icon }) => (
          <button key={label} aria-label={`Move image ${label}`} className="size-btn"
            onClick={() => onMove({ x: clamp(position.x + x), y: clamp(position.y + y) })}>
            {icon}
          </button>
        ))}
        <button className="size-btn auto-btn" onClick={() => onMove(centered)}>Center</button>
      </div>
    </div>
  );
}

export default function ImagePage({
  imageInputRef,
  imageUploadBusy,
  imageRemoveMode,
  setImageRemoveMode,
  clearScreen,
  uploadedImages,
  activeImageId,
  presentImage,
  removeUploadedImage,
  handleImageUpload,
  imagePosition,
  setImagePosition,
  displayImageSize,
  setDisplayImageSize
}) {
  const [sharing, setSharing] = useState(false);
  const share = async image => {
    setSharing(true);
    try {
      const blob = await (await fetch(image.dataUrl)).blob();
      await shareImageFile(blob);
    } catch (error) {
      if (error.name !== 'AbortError') notify(error.message || 'Could not share image.', 'error');
    } finally {
      setSharing(false);
    }
  };
  const active = uploadedImages.find(item => item.id === activeImageId);
  return (
    <div className="image-share-panel">
      <div className="image-share-topbar">
        <button className="btn-save" disabled={imageUploadBusy} onClick={() => imageInputRef.current?.click()}>
          <FaImage /> {imageUploadBusy ? 'Loading images…' : 'Upload Images'}
        </button>
        <button
          className={`image-remove-mode-btn ${imageRemoveMode ? 'active' : ''}`}
          onClick={() => setImageRemoveMode(v => !v)}
          disabled={!uploadedImages.length}
          aria-pressed={imageRemoveMode}
          title="Toggle remove mode"
        >
          {imageRemoveMode ? 'Done' : 'Remove'}
        </button>
        <button className="mini-clear-btn" onClick={clearScreen} title="Clear TV Screen">Clear</button>
        <span className="image-limit-text">{uploadedImages.length}/20 images</span>
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          multiple
          style={{ display: 'none' }}
          onChange={handleImageUpload}
        />
      </div>

      {imageRemoveMode ? (
        <p className="image-position-hint" role="status">Tap an image to remove it from this list. The original stays on your phone.</p>
      ) : (
        <div className="size-picker image-size-picker">
          <label>Image Size:</label>
          <button className="size-btn" aria-label="Zoom out" onClick={() => setDisplayImageSize(prev => prev === 'auto' ? 80 : Math.max(20, prev - 5))}>-</button>
          <button className={`size-btn auto-btn ${displayImageSize === 'auto' ? 'active' : ''}`} onClick={() => { setImagePosition(centered); setDisplayImageSize('auto'); }}>Auto</button>
          <button className="size-btn" aria-label="Zoom in" onClick={() => setDisplayImageSize(prev => prev === 'auto' ? 105 : Math.min(200, prev + 5))}>+</button>
          <span className="size-val">{displayImageSize === 'auto' ? 'Fitting' : `${displayImageSize}%`}</span>
        </div>
      )}

      {active && !imageRemoveMode && (
        <ImagePreview key={active.id} image={active} size={displayImageSize}
          position={imagePosition} onMove={setImagePosition} />
      )}

      <div className="image-grid">
        {uploadedImages.length === 0 ? (
          <div className="image-empty">Upload images, then tap one to present it on TV.</div>
        ) : (
          uploadedImages.map(imageItem => (
            <div
              key={imageItem.id}
              className={`image-tile ${activeImageId === imageItem.id ? 'active' : ''}`}
            >
              <button type="button" className="image-select"
                aria-label={`${imageRemoveMode ? 'Remove' : 'Present'} ${imageItem.name}`}
                onClick={() => imageRemoveMode ? removeUploadedImage(imageItem.id) : presentImage(imageItem)}>
                {imageRemoveMode && <span className="image-remove-btn" aria-hidden="true"><FaTrash /></span>}
                <img src={imageItem.dataUrl} alt="" className="image-thumb" />
                <span className="image-name">{imageItem.name}</span>
                {activeImageId === imageItem.id && <span className="image-presented-badge">Presented</span>}
              </button>
              {!imageRemoveMode && (
                <button className="image-share-file" disabled={sharing}
                  aria-label={`Share ${imageItem.name}`} onClick={() => share(imageItem)}>
                  <FaShareAlt /> Share
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
