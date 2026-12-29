import { useEffect, useRef, useSyncExternalStore } from 'react';
import { FaCheckCircle, FaExclamationCircle, FaTimes } from 'react-icons/fa';
import { currentMessage, dismissMessage, subscribe } from './feedback';

export default function Feedback() {
  const message = useSyncExternalStore(subscribe, currentMessage);
  const dialog = useRef(null);

  useEffect(() => {
    if (!message) return;
    if (message.kind === 'success') {
      const timer = setTimeout(dismissMessage, 3500);
      return () => clearTimeout(timer);
    }
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, [message]);

  if (!message) return null;
  if (message.kind === 'success') {
    return (
      <div className="app-toast" role="status">
        <FaCheckCircle />
        <span>{message.text}</span>
        <button aria-label="Dismiss" onClick={() => dismissMessage()}><FaTimes /></button>
      </div>
    );
  }
  return (
    <dialog ref={dialog} className="app-dialog" aria-labelledby="message-title"
      aria-describedby="message-body" onCancel={e => { e.preventDefault(); dismissMessage(); }}>
      <div id="message-title">
        {message.kind === 'error' ? <FaExclamationCircle /> : <img src="/mark.png" alt="" />}
        WorshipCast
      </div>
      <p id="message-body">{message.text}</p>
      <div className="message-actions">
        {message.action && <button onClick={() => dismissMessage()}>Cancel</button>}
        <button className="primary-action" onClick={() => dismissMessage(true)}>{message.action || 'OK'}</button>
      </div>
    </dialog>
  );
}
