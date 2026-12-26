/** Shows money with digits that roll to their new value when the text changes. */
export function RollingMoney({ text }: { text: string }) {
  const chars = Array.from(text);

  return (
    <span className="rolling-money" aria-hidden="true">
      {chars.map((char, index) => {
        if (char >= '0' && char <= '9') {
          const digit = Number(char);
          return (
            <span key={index} className="roll-slot">
              <span
                className="roll-strip"
                style={{ transform: `translateY(calc(var(--roll-step, 1em) * ${-digit}))` }}
              >
                {'0123456789'.split('').map((item, itemIndex) => (
                  <span key={itemIndex} className="roll-digit">
                    {item}
                  </span>
                ))}
              </span>
            </span>
          );
        }
        return (
          <span key={index} className="roll-char">
            {char}
          </span>
        );
      })}
    </span>
  );
}
