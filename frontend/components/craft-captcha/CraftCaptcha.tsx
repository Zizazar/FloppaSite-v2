"use client";

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { Info, RotateCcw, X } from "lucide-react";
import { click, collect, distribute, output, randomGame, result, type Data, type Game, type Stack } from "./engine";
import styles from "./craft.module.css";

type Props = { onClose: () => void; onSolved: () => void };

export default function CraftCaptcha(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<Data>();
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/craft/data.json", { signal: controller.signal }).then(res => {
      if (!res.ok) throw new Error();
      return res.json();
    }).then(setData).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [attempt]);
  return (
    <dialog ref={dialog} aria-label="Капча: верстак" className={styles.dialog} onCancel={props.onClose}
      onMouseDown={e => { if (e.target === e.currentTarget) props.onClose(); }}>
      <div className={styles.content}>
        <button type="button" className={styles.close} aria-label="Закрыть" onClick={props.onClose}><X /></button>
        {data ? <Board data={data} onSolved={props.onSolved} /> :
          <header>{error ? <button type="button" onClick={() => { setError(false); retry(attempt + 1); }}>
            Не удалось загрузить рецепты. Повторить
          </button> : "Загрузка верстака…"}</header>}
      </div>
    </dialog>
  );
}

function Icon({ data, stack }: { data: Data; stack: Stack }) {
  const { index } = data.items[stack.id];
  return <span className={styles.icon} style={{
    backgroundPosition: `${index % 40 / 39 * 100}% ${Math.floor(index / 40) / 35 * 100}%`,
  }}>{stack.count > 1 && <b>{stack.count}</b>}</span>;
}

function at(e: PointerEvent) {
  const slot = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-slot]");
  return slot ? Number(slot.dataset.slot) : -1;
}

type Gesture = { start: Game; right: boolean; indices: number[]; picked: boolean; pointer: number };

function Board({ data, onSolved }: { data: Data; onSolved: () => void }) {
  const [initial, setInitial] = useState(() => randomGame(data));
  const [game, setGame] = useState(initial);
  const [help, setHelp] = useState(false);
  const [one, setOne] = useState(false);
  const [cursor, setCursor] = useState({ x: 0, y: 0, index: -1, touch: false });
  const gesture = useRef<Gesture | null>(null);
  const last = useRef({ time: 0, index: -1 });
  const slots = [...game.slots, result(data, game)];
  const hovered = slots[cursor.index];
  const tooltip = hovered && data.items[hovered.id];
  const name = data.items[game.target].title;

  function reset(next: Game) {
    gesture.current = null;
    setInitial(next);
    setGame(next);
    setHelp(false);
  }
  function point(e: PointerEvent) {
    const index = at(e);
    setCursor({ x: e.clientX, y: e.clientY, index, touch: e.pointerType === "touch" });
    return index;
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    const index = point(e);
    if (index < 0 || gesture.current || e.button === 1 || game.solved) return;
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    const right = e.button === 2 || (one && e.pointerType === "touch");
    const twice = !right && !e.shiftKey && last.current.index === index && e.timeStamp - last.current.time < 250;
    last.current = { index, time: right || e.shiftKey ? 0 : e.timeStamp };
    if (twice && game.hand && !slots[index] && index !== output) {
      setGame(collect(data, game));
      return;
    }
    if (index === output || e.shiftKey) {
      setGame(click(data, game, index, right, e.shiftKey));
      return;
    }
    const start = game.hand ? game : click(data, game, index, right);
    if (!start.hand) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    gesture.current = { start, right, picked: !game.hand, indices: [index], pointer: e.pointerId };
    setGame(start);
  }
  function drag(e: PointerEvent, end: boolean) {
    const index = point(e);
    const g = gesture.current;
    if (!g || g.pointer !== e.pointerId) return;
    if (index >= 0 && index < output && !g.indices.includes(index)) g.indices.push(index);
    const targets = g.picked ? g.indices.slice(1) : g.indices;
    if (targets.length > 1) setGame(distribute(data, g.start, targets, g.right));
    else if (end && targets.length && index === targets[0])
      setGame(click(data, g.start, index, g.right && !g.picked));
    if (end) gesture.current = null;
  }

  return <>
    <header>
      {game.solved ? "Готово!" : "Скрафтите предмет"}
      <strong aria-live="polite">{name}</strong>
      {game.solved ? "Нажмите «Подтвердить»." : "Заберите результат из слота справа."}
    </header>
    <div className={styles.table} tabIndex={-1} onContextMenu={e => e.preventDefault()}
      onPointerDown={down} onPointerMove={e => drag(e, false)} onPointerUp={e => drag(e, true)}
      onPointerCancel={() => { if (gesture.current) setGame(gesture.current.start); gesture.current = null; }}
      onPointerLeave={() => setCursor(c => ({ ...c, index: -1 }))}
      onKeyDown={e => {
        const index = cursor.index >= 0 ? cursor.index : Number((e.target as HTMLElement).dataset.slot);
        if (game.solved || !Number.isInteger(index) || gesture.current) return;
        if (/^[1-9]$/.test(e.key)) setGame(click(data, game, index, false, false, 35 + Number(e.key)));
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setGame(click(data, game, index, e.key === " ", e.shiftKey));
        }
      }}>
      <span className={styles.craft}>Создание</span>
      <span className={styles.inventory}>Инвентарь</span>
      {slots.map((stack, i) => {
        const x = i === output ? 119 : i < 9 ? 29 + i % 3 * 18 : 7 + i % 9 * 18;
        const y = i === output ? 29 : i < 9 ? 16 + Math.floor(i / 3) * 18 : i >= 36 ? 141 : 83 + Math.floor((i - 9) / 9) * 18;
        return <button type="button" key={i} data-slot={i}
          aria-label={`${i === output ? "Результат" : i < 9 ? "Создание" : "Инвентарь"}: ${stack ? `${data.items[stack.id].title}, ${stack.count}` : "Пусто"}`}
          className={styles.slot} data-active={cursor.index === i}
          style={{ left: `${100*x/176}%`, top: `${100*y/166}%` }}>
          {stack && <Icon data={data} stack={stack} />}
        </button>;
      })}
      {game.hand && !game.solved && <span className={styles.hand} style={{ left: cursor.x, top: cursor.y - (cursor.touch ? 36 : 0) }}>
        <Icon stack={game.hand} data={data} />
      </span>}
      {!game.hand && tooltip && !cursor.touch &&
        <span className={styles.tip} data-rarity={tooltip.rarity} style={{ left: cursor.x, top: cursor.y,
          transform: `translate(${cursor.x > window.innerWidth / 2 ? "calc(-100% - 14px)" : "14px"}, ${cursor.y < window.innerHeight / 2 ? "-12px" : "calc(-100% + 12px)"})` }}>
          {tooltip.title}
          {tooltip.attributes?.map((line, i) => <span key={line} data-color={line.slice(0, 2)}>
            {i ? line.slice(2) : line}
          </span>)}
        </span>}
    </div>
    {help && <p className={styles.help}>ЛКМ — взять или положить стопку. ПКМ — взять половину или положить один.
      Проведите стопкой по ячейкам, чтобы распределить её. Shift + клик — быстро перенести или создать всё.
      Клавиши 1–9 — обмен с нижним рядом.</p>}
    <footer>
      <button type="button" aria-label="Начать заново" title="Начать заново" onClick={() => reset(initial)}><RotateCcw /></button>
      <button type="button" aria-label="Управление" aria-expanded={help} onClick={() => setHelp(!help)}><Info /></button>
      <button type="button" className={styles.touch} aria-pressed={one} onClick={() => setOne(!one)}>По 1</button>
      <button type="button" className={styles.submit}
        onClick={() => game.solved ? onSolved() : reset(randomGame(data, game.target))}>
        {game.solved ? "Подтвердить" : "Пропустить"}
      </button>
    </footer>
  </>;
}
