// "How to ride": three cards shown once, before a rider's first ride, so nobody
// spends their one ranked ride learning the controls.
import { useState, type ReactNode } from 'react';
import { markSeen } from './seen';

type Card = { art: ReactNode; title: string; body: string };

const CARDS: Card[] = [
  {
    art: (
      <div className="tut-sign">
        <small>
          <span lang="hi">इंडिया गेट</span>
          <span>INDIA GATE 3 KM</span>
        </small>
        <b>27 + 15</b>
      </div>
    ),
    title: 'Signs come out of the fog',
    body: 'Each sign holds a sum. Type the answer on the keypad before the sign reaches you. Right answers speed you up.',
  },
  {
    art: (
      <div className="tut-costs">
        <span>
          <b className="bad">+1 s</b> wrong try
        </span>
        <span>
          <b className="bad">+3 s</b> missed sign
        </span>
        <span>
          <b>Skip</b> if you're stuck
        </span>
      </div>
    ),
    title: 'Mistakes cost time',
    body: 'Keep typing until it is right. Your time is the clock at the last sign plus any penalties. Lower is better.',
  },
  {
    art: (
      <div className="tut-ghosts">
        <i />
        <i className="rival" />
        <i />
        <span className="fr-tag rival">u/your_rival</span>
      </div>
    ),
    title: 'Race today’s Redditors',
    body: 'The pale riders are real runs from today. Your rival is the one just faster than you. Your first ride each day counts for the board.',
  },
];

export const Tutorial = ({ onDone, cta }: { onDone: () => void; cta: string }) => {
  const [i, setI] = useState(0);
  const card = CARDS[i]!;
  const last = i === CARDS.length - 1;
  const next = () => {
    if (!last) return setI(i + 1);
    markSeen();
    onDone();
  };
  return (
    <div className="fr-panel tut" role="dialog" aria-label="How to ride">
      <p className="fr-dim">How to ride · {i + 1} of {CARDS.length}</p>
      <div className="tut-card" key={i}>
        <div className="tut-art">{card.art}</div>
        <h2>{card.title}</h2>
        <p>{card.body}</p>
      </div>
      <div className="tut-dots" aria-hidden="true">
        {CARDS.map((_, k) => (
          <i key={k} className={k === i ? 'on' : ''} />
        ))}
      </div>
      <button type="button" className="fr-btn" onClick={next}>
        {last ? cta : 'Next'}
      </button>
    </div>
  );
};
