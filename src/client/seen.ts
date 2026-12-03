// Whether this device has seen the How to ride cards.
const KEY = 'fogride-tutored';

export const seenTutorial = (): boolean => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

export const markSeen = () => {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    // storage blocked: the cards just show again next time
  }
};

