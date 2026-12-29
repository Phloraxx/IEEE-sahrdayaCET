// Scramble from the goal with reversible taps: every board has a solution.
const patterns = [
  [1, 4, 6],
  [0, 2, 7],
  [1, 3, 5, 7],
  [0, 2, 4, 6, 8],
  [0, 1, 3, 5, 7, 8],
];
const cross = (i) =>
  [i, i - 3, i + 3, i % 3 ? i - 1 : -1, i % 3 < 2 ? i + 1 : -1].filter(
    (n) => n >= 0 && n < 9,
  );
export function darkRoom({ $, quiet, stamp }) {
  const board = $("#board"),
    room = $("#room"),
    msg = $("#moved"),
    undo = $("#undoLight"),
    reset = $("#resetboard");
  let level = 0,
    won = false;
  const moves = [],
    grid = Array(9);
  const tiles = grid.fill(true).map((_, i) => {
    const b = document.createElement("button");
    b.setAttribute(
      "aria-label",
      `Light ${i + 1}, row ${Math.floor(i / 3) + 1}, column ${(i % 3) + 1}`,
    );
    b.innerHTML = '<span aria-hidden="true"></span>';
    b.onclick = () => {
      moves.push(i);
      flip(i);
      paint(i);
    };
    b.onkeydown = (e) => {
      const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }[
        e.key
      ];
      if (!d) return;
      e.preventDefault();
      if (cross(i).includes(i + d)) tiles[i + d].focus();
    };
    board.append(b);
    return b;
  });
  function flip(i) {
    for (const n of cross(i)) grid[n] = !grid[n];
  }
  function paint(origin) {
    won = grid.every(Boolean);
    const count = moves.length;
    const affected = origin === undefined ? [] : cross(origin);
    tiles.forEach((el, i) => {
      el.setAttribute("aria-pressed", String(grid[i]));
      el.disabled = won;
      if (quiet()) return;
      if (won || affected.includes(i) || origin === undefined) {
        el.getAnimations().forEach((a) => a.cancel());
        const delay = won
          ? i * 52
          : origin === undefined
            ? ((i % 3) + Math.floor(i / 3)) * 33
            : i === origin
              ? 0
              : 58;
        el.animate(
          [
            { transform: "scale(1)" },
            { transform: "scale(.86) translateY(3px)" },
            { transform: "scale(1.04) translateY(-2px)" },
            { transform: "scale(1)" },
          ],
          { duration: won ? 460 : 270, delay, easing: "ease-out" },
        );
      }
    });
    board.classList.toggle("complete", won);
    undo.disabled = won || !count;
    reset.textContent = won
      ? level === patterns.length - 1
        ? "Play again"
        : "Next level"
      : "Reset";
    const total = `${count} ${count === 1 ? "move" : "moves"}`;
    msg.textContent = won
      ? `${level === patterns.length - 1 ? "All rooms lit" : "Room lit"} in ${total}!`
      : count ? total : "";
    if (won) {
      stamp("room");
      reset.focus({ preventScroll: true });
    }
  }
  function load() {
    $("#roomLevel").textContent = `Level ${level + 1}`;
    moves.length = 0;
    grid.fill(true);
    patterns[level].forEach(flip);
    paint();
  }
  undo.onclick = () => {
    if (!moves.length || won) return;
    const last = moves.pop();
    flip(last);
    paint(last);
    if (undo.disabled) tiles[last].focus({ preventScroll: true });
  };
  reset.onclick = () => {
    if (won) level = (level + 1) % patterns.length;
    load();
    tiles[0].focus({ preventScroll: true });
  };
  $("#labnight").onclick = () => {
    if (!board.hasAttribute("data-started")) {
      load();
      board.dataset.started = "true";
    }
    room.showModal();
    if (won) reset.focus();
  };
  $("#leaveboard").onclick = () => room.close();
}
