import { useEffect, useRef, useMemo, useState } from 'react';
import { useBibleSwipe } from '../useBibleSwipe';
import { FaChevronLeft, FaChevronRight, FaTimes, FaSearch } from 'react-icons/fa';
import { createNote, saveNote, getNotes } from '../utils/notes';
import { notify } from '../feedback';

const BOOK_INFO = {
  Genesis:         { author: 'Moses',           period: 'c. 1446–1406 BC', theme: 'Creation, fall, flood, and the patriarchs — foundation of God\'s covenant with humanity.' },
  Exodus:          { author: 'Moses',           period: 'c. 1446–1406 BC', theme: 'God delivers Israel from Egypt through Moses and establishes the Law at Sinai.' },
  Leviticus:       { author: 'Moses',           period: 'c. 1446 BC',      theme: 'Instructions for worship, priestly duties, and holiness before a holy God.' },
  Numbers:         { author: 'Moses',           period: 'c. 1446–1406 BC', theme: 'Israel\'s 40-year wilderness journey following the census at Sinai.' },
  Deuteronomy:     { author: 'Moses',           period: 'c. 1406 BC',      theme: 'Moses reviews the Law and renews the covenant before Israel enters Canaan.' },
  Joshua:          { author: 'Joshua',          period: 'c. 1400–1370 BC', theme: 'Israel conquers and settles the Promised Land under Joshua\'s leadership.' },
  Judges:          { author: 'Samuel (trad.)',  period: 'c. 1380–1050 BC', theme: 'Cycles of sin, oppression, and deliverance through God-appointed judges.' },
  Ruth:            { author: 'Samuel (trad.)',  period: 'c. 1100 BC',      theme: 'A story of loyalty, redemption, and God\'s grace across cultural boundaries.' },
  '1 Samuel':      { author: 'Samuel / Nathan', period: 'c. 1050–1000 BC', theme: 'Israel requests a king; the rise and fall of Saul and the rise of David.' },
  '2 Samuel':      { author: 'Nathan / Gad',    period: 'c. 1010–970 BC',  theme: 'David\'s reign over united Israel — triumphs, failures, and restoration.' },
  '1 Kings':       { author: 'Jeremiah (trad.)', period: 'c. 971–560 BC',  theme: 'Solomon\'s wisdom and the temple, followed by Israel\'s tragic division.' },
  '2 Kings':       { author: 'Jeremiah (trad.)', period: 'c. 853–560 BC',  theme: 'The fall of Israel (722 BC) and Judah (586 BC) through persistent unfaithfulness.' },
  '1 Chronicles':  { author: 'Ezra (trad.)',    period: 'c. 450–400 BC',   theme: 'Genealogies and David\'s reign from a priestly, temple-focused perspective.' },
  '2 Chronicles':  { author: 'Ezra (trad.)',    period: 'c. 450–400 BC',   theme: 'Solomon through Judah\'s fall, emphasising worship, reform, and covenant.' },
  Ezra:            { author: 'Ezra',            period: 'c. 458 BC',       theme: 'Return from Babylon and rebuilding of the temple in Jerusalem.' },
  Nehemiah:        { author: 'Nehemiah',        period: 'c. 445 BC',       theme: 'Nehemiah leads the rebuilding of Jerusalem\'s walls and revival of the people.' },
  Esther:          { author: 'Unknown',         period: 'c. 480 BC',       theme: 'God\'s hidden providence protecting the Jewish people in the Persian empire.' },
  Job:             { author: 'Unknown',         period: 'Unknown',         theme: 'Wrestling with suffering, divine sovereignty, and the limits of human wisdom.' },
  Psalms:          { author: 'David & others',  period: 'c. 1000–400 BC',  theme: '150 poems of praise, lament, and wisdom — the hymn book of ancient Israel.' },
  Proverbs:        { author: 'Solomon & others', period: 'c. 950–700 BC',  theme: 'Practical wisdom for everyday godly living.' },
  Ecclesiastes:    { author: 'Solomon (trad.)', period: 'c. 935 BC',       theme: 'Searching for meaning; life is empty apart from fearing God and keeping His commands.' },
  'Song of Songs': { author: 'Solomon',       period: 'c. 970–930 BC',   theme: 'A celebration of romantic love and intimacy within the covenant of marriage.' },
  Isaiah:          { author: 'Isaiah',          period: 'c. 740–680 BC',   theme: 'Judgment and salvation; messianic prophecies of the Suffering Servant and coming King.' },
  Jeremiah:        { author: 'Jeremiah',        period: 'c. 627–586 BC',   theme: 'Warning of Babylon\'s conquest and the promise of a new covenant with Israel.' },
  Lamentations:    { author: 'Jeremiah',        period: 'c. 586 BC',       theme: 'Mourning and raw grief over the destruction of Jerusalem by Babylon.' },
  Ezekiel:         { author: 'Ezekiel',         period: 'c. 593–573 BC',   theme: 'Visions of divine judgment, the glory of God, and the future restoration of Israel.' },
  Daniel:          { author: 'Daniel',          period: 'c. 605–536 BC',   theme: 'Faithfulness in exile; apocalyptic visions of world empires and God\'s eternal kingdom.' },
  Hosea:           { author: 'Hosea',           period: 'c. 755–715 BC',   theme: 'God\'s relentless faithful love despite Israel\'s spiritual adultery.' },
  Joel:            { author: 'Joel',            period: 'c. 830 BC',       theme: 'Locust plague as divine judgment; call to repentance and promise of the Spirit.' },
  Amos:            { author: 'Amos',            period: 'c. 760–750 BC',   theme: 'God\'s judgment on social injustice and empty religion without righteous living.' },
  Obadiah:         { author: 'Obadiah',         period: 'c. 845 or 586 BC', theme: 'Judgment against Edom for gloating over Jerusalem\'s destruction.' },
  Jonah:           { author: 'Jonah',           period: 'c. 785–775 BC',   theme: 'God\'s mercy extends beyond Israel — even to Israel\'s greatest enemies.' },
  Micah:           { author: 'Micah',           period: 'c. 740–700 BC',   theme: 'Justice, humility, and the prophecy of the coming ruler born in Bethlehem.' },
  Nahum:           { author: 'Nahum',           period: 'c. 663–612 BC',   theme: 'The fall of Nineveh; God\'s justice ultimately avenges His people.' },
  Habakkuk:        { author: 'Habakkuk',        period: 'c. 609–605 BC',   theme: 'Wrestling with God\'s ways; the just shall live by faith despite circumstances.' },
  Zephaniah:       { author: 'Zephaniah',       period: 'c. 640–609 BC',   theme: 'The coming Day of the Lord brings judgment, then joyful restoration.' },
  Haggai:          { author: 'Haggai',          period: 'c. 520 BC',       theme: 'Challenging the returned exiles to prioritise rebuilding the temple of God.' },
  Zechariah:       { author: 'Zechariah',       period: 'c. 520–480 BC',   theme: 'Messianic visions and prophecies pointing to the coming King and Shepherd.' },
  Malachi:         { author: 'Malachi',         period: 'c. 430 BC',       theme: 'A call to covenant faithfulness and the promise of the forerunner before the Messiah.' },
  Matthew:         { author: 'Matthew',         period: 'c. AD 50–70',     theme: 'Jesus as the Messiah-King who fulfils the Law and Prophets and establishes His kingdom.' },
  Mark:            { author: 'Mark',            period: 'c. AD 50–65',     theme: 'Jesus the active Servant — the shortest gospel, fast-paced, full of action.' },
  Luke:            { author: 'Luke',            period: 'c. AD 60–62',     theme: 'Jesus the perfect Son of Man; the Saviour of all people — especially the marginalised.' },
  John:            { author: 'John',            period: 'c. AD 85–95',     theme: 'Jesus the divine Son of God — believe in Him and receive eternal life.' },
  Acts:            { author: 'Luke',            period: 'c. AD 62',        theme: 'The Holy Spirit empowers the church to spread the gospel from Jerusalem to Rome.' },
  Romans:          { author: 'Paul',            period: 'c. AD 57',        theme: 'God\'s righteousness revealed in the gospel — justification by faith alone.' },
  '1 Corinthians': { author: 'Paul',            period: 'c. AD 54–55',     theme: 'Practical church issues: unity, gifts of the Spirit, and the resurrection.' },
  '2 Corinthians': { author: 'Paul',            period: 'c. AD 55–56',     theme: 'Paul\'s defence of his ministry; God\'s strength is perfected in weakness.' },
  Galatians:       { author: 'Paul',            period: 'c. AD 48–49',     theme: 'Freedom from the law; justification is by faith in Christ alone, not works.' },
  Ephesians:       { author: 'Paul',            period: 'c. AD 60–62',     theme: 'The church as Christ\'s body; spiritual blessings and walking worthy of the calling.' },
  Philippians:     { author: 'Paul',            period: 'c. AD 61',        theme: 'Joy in Christ even in imprisonment; pressing on toward the goal.' },
  Colossians:      { author: 'Paul',            period: 'c. AD 60–62',     theme: 'Christ\'s supremacy over all creation and as the head of the church.' },
  '1 Thessalonians': { author: 'Paul',          period: 'c. AD 50–51',     theme: 'Encouragement for a young church; readiness for the return of Christ.' },
  '2 Thessalonians': { author: 'Paul',          period: 'c. AD 51',        theme: 'Clarifying end-times confusion; standing firm and working faithfully.' },
  '1 Timothy':     { author: 'Paul',            period: 'c. AD 63–65',     theme: 'Pastoral instructions for church order, leadership, and sound doctrine.' },
  '2 Timothy':     { author: 'Paul',            period: 'c. AD 66–67',     theme: 'Paul\'s final charge to Timothy: guard the gospel, endure hardship.' },
  Titus:           { author: 'Paul',            period: 'c. AD 63–65',     theme: 'Instructions for church leadership and godly living in a pagan culture.' },
  Philemon:        { author: 'Paul',            period: 'c. AD 60–62',     theme: 'A plea for forgiveness and reconciliation — a slave received as a brother.' },
  Hebrews:         { author: 'Unknown',         period: 'c. AD 64–70',     theme: 'Jesus is the ultimate high priest; the new covenant far surpasses the old.' },
  James:           { author: 'James',           period: 'c. AD 44–49',     theme: 'Genuine faith produces good works; practical Christian ethics for daily life.' },
  '1 Peter':       { author: 'Peter',           period: 'c. AD 62–64',     theme: 'Hope and holy living for believers suffering in a hostile world.' },
  '2 Peter':       { author: 'Peter',           period: 'c. AD 65–68',     theme: 'Warning against false teachers; the Lord\'s return is certain.' },
  '1 John':        { author: 'John',            period: 'c. AD 85–95',     theme: 'Assurance of salvation through love, truth, and fellowship with God.' },
  '2 John':        { author: 'John',            period: 'c. AD 85–95',     theme: 'Walking in truth and love; guarding the church against false teachers.' },
  '3 John':        { author: 'John',            period: 'c. AD 85–95',     theme: 'Commending hospitality in ministry and faithful workers like Gaius.' },
  Jude:            { author: 'Jude',            period: 'c. AD 65–80',     theme: 'Contending earnestly for the faith against infiltrating false teachers.' },
  Revelation:      { author: 'John',            period: 'c. AD 94–96',     theme: 'Christ\'s ultimate victory over evil and the vision of the glorious new creation.' },
};

const tabs = ['Context', 'Compare', 'Concordance', 'About book', 'Notes'];
const words = text => text.normalize().match(/[\p{L}\p{M}]+/gu) || [];

function VerseNote({ reference }) {
  const [note, setNote] = useState(() =>
    getNotes().find(item => item.verseRef === reference) || createNote({ title: reference, verseRef: reference })
  );
  const [saved, setSaved] = useState(false);

  const update = fields => {
    const next = { ...note, ...fields };
    setNote(next);
    try {
      saveNote(next);
      setSaved(true);
    } catch {
      setSaved(false);
      notify('Could not save this note. Check device storage.', 'error');
    }
  };

  return (
    <div className="verse-note">
      <input aria-label="Note title" value={note.title} onChange={e => update({ title: e.target.value })} />
      <textarea placeholder="Write your notes here…" value={note.content} onChange={e => update({ content: e.target.value })} />
      {saved && <span role="status">Saved in Notes</span>}
    </div>
  );
}

export default function StudyPage({
  selectedBibleBook: book, bibleChapterNumber: chapter, bibleVerses: verses,
  initialVerseData, onClose, presentBibleVerse, selectedBibleChapterIndex,
  activeBibleVerseKey, onPreviousChapter, onNextChapter, firstChapter, lastChapter,
  goToBibleChapter, onDrawerOpen, onBookSheetOpen, openQuickSelect,
}) {
  const [verseNumber, setVerseNumber] = useState(initialVerseData.verseNo);
  const verse = verses.find(v => String(v.verse) === verseNumber) || verses[0];
  const panel = useRef(null);
  const list = useRef(null);
  const [ratio, setRatio] = useState(.45);
  useBibleSwipe(list, goToBibleChapter, selectedBibleChapterIndex);
  useEffect(() => {
    list.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'center' });
  }, [verse]);

  const [tab, setTab] = useState('Context');
  const [term, setTerm] = useState('');
  const [compare, setCompare] = useState(null);
  const index = verses.indexOf(verse);
  const reference = `${book.tamil || book.english} ${chapter}:${verse.verse}`;
  const info = BOOK_INFO[book.english];
  const comparisonChapter = compare?.chapter || chapter;
  const comparisonVerses = book.chapters[comparisonChapter - 1].verses;
  const comparisonIndex = compare?.index ?? (index + 1) % verses.length;
  const verseWords = [...new Set(words(verse.text))];
  const matches = useMemo(() => {
    if (tab !== 'Concordance') return [];
    const source = new Set(term ? [term] : words(verse.text));
    return book.chapters.flatMap(ch => ch.verses.flatMap(item => {
      if (item === verse) return [];
      const shared = [...new Set(words(item.text).filter(w => source.has(w)))];
      return shared.length ? [{ chapter: ch.chapter, item, shared }] : [];
    })).sort((a, b) => b.shared.length - a.shared.length);
  }, [book, verse, term, tab]);

  const select = next => {
    setTerm('');
    setVerseNumber(String(next.verse));
    presentBibleVerse(next.text, next.verse);
  };

  return (
    <div className="study-page">
      <section ref={panel} className="verse-study-panel" aria-label="Verse study">
        <div className="study-header-bar">
          <button className="study-exit-btn" aria-label="Close study" onClick={onClose}><FaTimes /></button>
          <div className="study-header-nav">
            <button className="study-header-nav-btn" disabled={firstChapter} onClick={onPreviousChapter}><FaChevronLeft /></button>
            <button className="study-header-book-btn" onClick={onBookSheetOpen}>
              <span className="study-header-book-name">{book.tamil || book.english}</span>
              <span className="study-header-chapter">· {chapter}</span>
            </button>
            <button className="study-header-nav-btn" disabled={lastChapter} onClick={onNextChapter}><FaChevronRight /></button>
          </div>
          <div className="study-header-actions">
            <button className="study-header-icon-btn" onClick={onDrawerOpen} title="Display settings">•••</button>
            <button className="study-header-icon-btn" onClick={openQuickSelect} title="Search"><FaSearch /></button>
          </div>
        </div>
        <div className="study-verse-list-area" style={{ flex: `0 0 ${ratio * 100}%` }}>
          <div ref={list} className="bible-verse-list">
            {verses.map(item => {
              const key = `${book.english}-${chapter}-${item.verse}`;
              const active = activeBibleVerseKey === key;
              return (
                <div key={key} className={`bible-verse-item${active ? ' active' : item === verse ? ' studying' : ''}`}>
                  <button className="bible-verse-body" aria-pressed={item === verse} onClick={() => select(item)}>
                    <span className="bible-verse-no">{item.verse}</span>
                    <span lang="ta" className="bible-verse-text">{item.text}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
        <div className="study-resize-handle" style={{ touchAction: 'none' }}
          onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={e => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const bounds = panel.current.getBoundingClientRect();
            const start = list.current.getBoundingClientRect().top;
            setRatio(Math.min(.7, Math.max(.15, (e.clientY - start) / bounds.height)));
          }}>
          <div className="study-resize-grip" />
        </div>
        <div className="study-tab-bar">
          {tabs.map(label => (
            <button key={label} className={`study-tab-btn${tab === label ? ' active' : ''}`}
              aria-pressed={tab === label} onClick={() => setTab(label)}>{label}</button>
          ))}
        </div>
        <div className="study-tab-content" key={tab + reference}>
          {tab === 'Context' && (
            <div className="study-section">
              {verses.slice(Math.max(0, index - 4), index + 5).map(item => (
                <button key={item.verse} className={`study-context-verse${item === verse ? ' study-context-verse-focus' : ''}`}
                  onClick={() => select(item)}>
                  <span className="study-context-ref">{item.verse}</span>
                  <span lang="ta" className="study-context-text">{item.text}</span>
                </button>
              ))}
            </div>
          )}
          {tab === 'Compare' && (
            <div className="study-section">
              <label>Compare with another verse in {book.tamil || book.english}</label>
              <div className="study-controls">
                <select aria-label="Comparison chapter" value={comparisonChapter}
                  onChange={e => setCompare({ chapter: Number(e.target.value), index: 0 })}>
                  {book.chapters.map(ch => <option key={ch.chapter} value={ch.chapter}>Chapter {ch.chapter}</option>)}
                </select>
                <select aria-label="Comparison verse" value={comparisonIndex}
                  onChange={e => setCompare({ chapter: comparisonChapter, index: Number(e.target.value) })}>
                  {comparisonVerses.map((v, i) => (
                    <option key={v.verse} value={i}>Verse {v.verse}</option>
                  ))}
                </select>
              </div>
              <p lang="ta">{comparisonVerses[comparisonIndex].text}</p>
            </div>
          )}
          {tab === 'Concordance' && (
            <div className="study-section">
              <div className="study-concordance-words">
                {['', ...verseWords].map(word => (
                  <button key={word} className={`font-chip${word === term ? ' active' : ''}`} onClick={() => setTerm(word)}>
                    {word || 'All words'}
                  </button>
                ))}
              </div>
              <span className="study-section-meta">{matches.length} other verses in {book.tamil || book.english} · Top {Math.min(matches.length, 30)} matches</span>
              {matches.slice(0, 30).map(match => (
                <div key={match.chapter + ':' + match.item.verse} className="study-concordance-item">
                  <strong className="study-concordance-ref">{book.tamil || book.english} {match.chapter}:{match.item.verse}</strong>
                  <p lang="ta" className="study-concordance-text">{match.item.text}</p>
                  <div className="study-concordance-words">
                    {match.shared.map(word => <span className="study-word-chip" key={word}>{word}</span>)}
                  </div>
                </div>
              ))}
            </div>
          )}
          {tab === 'About book' && (
            <div className="study-section">
              <div className="study-about-book-title">{book.tamil} · {book.english}</div>
              <div className="study-section-meta">{book.chapters.length} chapters · {verses.length} verses in chapter {chapter}</div>
              {info && <>
                <div className="study-about-card">{info.theme}</div>
                <div>Author · {info.author}</div>
                <div>Period · {info.period}</div>
              </>}
            </div>
          )}
          {tab === 'Notes' && <VerseNote reference={reference} />}
        </div>
      </section>
    </div>
  );
}
