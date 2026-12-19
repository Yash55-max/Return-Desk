"use client";

import { motion, useReducedMotion } from "framer-motion";

type Props = {
  text: string;
  className?: string;
  delay?: number;
  immediate?: boolean;
};

export function SplitText({
  text,
  className = "",
  delay = 0,
  immediate = false,
}: Props) {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return <span className={className}>{text}</span>;
  }

  const words = text.split(" ");
  let charIndex = 0;

  return (
    <span className={className} aria-label={text}>
      {words.map((word, w) => (
        <span
          key={w}
          className="mr-[0.22em] inline-block whitespace-nowrap last:mr-0"
          aria-hidden="true"
        >
          {[...word].map((ch) => {
            const idx = charIndex++;
            const motionProps = immediate
              ? {
                  initial: { opacity: 0, y: 18 },
                  animate: { opacity: 1, y: 0 },
                }
              : {
                  initial: { opacity: 0, y: 18 },
                  whileInView: { opacity: 1, y: 0 },
                  viewport: { once: true, amount: 0.5 },
                };
            return (
              <motion.span
                key={idx}
                className="inline-block"
                {...motionProps}
                transition={{
                  duration: 0.4,
                  ease: [0.22, 1, 0.36, 1],
                  delay: delay + idx * 0.018,
                }}
              >
                {ch}
              </motion.span>
            );
          })}
        </span>
      ))}
    </span>
  );
}
