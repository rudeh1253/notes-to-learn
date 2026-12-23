document.querySelectorAll("[data-simulator]").forEach(section => {
  const data = window[section.dataset.simulator || "guacamoleSimulation"];
  if (!data) return;

  section.innerHTML = `
    <p class="sim-intro">단계를 선택하면 관련 객체와 메시지의 이동 방향이 구조도에 표시됩니다.</p>
    <div class="sim-controls">
      <label class="sim-field">시나리오 <select data-sim="scenario"></select></label>
      <div class="sim-actions" role="group" aria-label="시뮬레이션 재생 제어">
        <button type="button" data-sim="reset">처음으로</button>
        <button type="button" data-sim="previous">← 이전</button>
        <button type="button" data-sim="play">자동 재생</button>
        <button type="button" data-sim="next">다음 →</button>
      </div>
      <label class="sim-field sim-speed">재생 간격
        <select data-sim="speed">
          <option value="2400">2.4초</option>
          <option value="4500" selected>4.5초</option>
          <option value="7500">7.5초</option>
        </select>
      </label>
    </div>
    <div class="sim-current">
      <h3 class="sim-step-title" aria-live="polite" aria-atomic="true"><span class="sim-count" data-sim="counter"></span><span data-sim="title"></span></h3>
      <ol class="sim-route" data-sim="route" aria-label="현재 단계의 전달 순서"></ol>
    </div>
    <figure class="sim-figure">
      <p class="sim-pan-hint" data-sim="panHint" hidden>구조도를 가로로 이동해 나머지 객체를 볼 수 있습니다.</p>
      <div class="sim-viewport" data-sim="viewport" role="region" tabindex="0" aria-label="객체와 프로세스 구조도">
        <div class="sim-board" data-sim="board">
          <canvas class="sim-wires" data-sim="canvas" aria-hidden="true"></canvas>
        </div>
      </div>
      <figcaption>연한 선은 이 시나리오에서 사용하는 경로입니다. 강조된 화살표는 현재 단계의 전달 방향을 나타냅니다.</figcaption>
    </figure>
    <article class="sim-explanation" aria-label="현재 단계 설명">
      <dl class="sim-exchange">
        <div><dt>메시지 · 호출</dt><dd><code data-sim="signal"></code></dd></div>
        <div><dt>전달 경계</dt><dd data-sim="transport"></dd></div>
      </dl>
      <p data-sim="detail"></p>
      <a data-sim="source">본문의 관련 설명 보기 ↓</a>
    </article>
    <div class="sim-picker" role="group" aria-label="단계 선택">
      <ol data-sim="steps"></ol>
    </div>`;

  const ui = Object.fromEntries(
    Array.from(section.querySelectorAll("[data-sim]"), element => [element.dataset.sim, element])
  );
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const theme = matchMedia("(prefers-color-scheme: dark)");
  const nodes = new Map();
  let scenario = data.scenarios[0];
  let current = 0;
  let timer;
  let frame;
  let playing = false;
  let passiveLinks = [];

  function element(tag, className, content) {
    const item = document.createElement(tag);
    item.className = className;
    if (content !== undefined) item.textContent = content;
    return item;
  }

  const heading = element("h2", "", section.dataset.simulatorTitle || "구조도와 단계별 시뮬레이션");
  heading.id = section.getAttribute("aria-labelledby");
  section.prepend(heading);

  ui.board.style.setProperty("--lanes", data.columns.length);
  for (const column of data.columns) {
    const lane = element("div", "sim-lane");
    lane.append(element("h3", "sim-lane-title", column.title));
    const cards = element("ul", "sim-nodes");
    for (const node of column.nodes) {
      const card = element("li", "sim-node");
      const title = element("strong", "sim-node-title");
      node.title.split(/(?=[A-Z][a-z])/).forEach((part, index) => {
        if (index) title.append(document.createElement("wbr"));
        title.append(part);
      });
      const role = element("span", "sim-node-role");
      role.hidden = true;
      card.append(
        title,
        element("small", "sim-node-detail", node.detail),
        role
      );
      nodes.set(node.id, { node, card, role });
      cards.append(card);
    }
    lane.append(cards);
    ui.board.append(lane);
  }

  data.scenarios.forEach((item, index) => {
    ui.scenario.add(new Option(item.title, index));
  });

  function segments(path) {
    return path.slice(1).map((to, index) => [path[index], to]);
  }

  function collapseLinks(steps) {
    const links = new Map();
    for (const step of steps) {
      for (const route of segments(step.path)) {
        const key = [...route].sort().join("|");
        links.set(key, route);
      }
    }
    return [...links.values()];
  }

  function measure() {
    const origin = ui.board.getBoundingClientRect();
    const boxes = new Map();
    for (const [id, { card }] of nodes) {
      const bounds = card.getBoundingClientRect();
      boxes.set(id, {
        x: bounds.left - origin.left + bounds.width / 2,
        y: bounds.top - origin.top + bounds.height / 2,
        w: bounds.width / 2,
        h: bounds.height / 2
      });
    }
    return { width: origin.width, height: origin.height, boxes };
  }

  function points(from, to, boxes) {
    const a = boxes.get(from);
    const b = boxes.get(to);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const horizontal = Math.abs(dx) > 8;
    const direction = Math.sign(horizontal ? dx : dy);
    const start = {
      x: a.x + (horizontal ? direction * (a.w + 2) : 0),
      y: a.y + (horizontal ? 0 : direction * (a.h + 2))
    };
    const end = {
      x: b.x - (horizontal ? direction * (b.w + 3) : 0),
      y: b.y - (horizontal ? 0 : direction * (b.h + 3))
    };
    const midpoint = (start.x + end.x) / 2;
    const control1 = horizontal ? { x: midpoint, y: start.y } : start;
    const control2 = horizontal ? { x: midpoint, y: end.y } : end;
    return Array.from({ length: 25 }, (_, index) => {
      const t = index / 24;
      const u = 1 - t;
      const interpolate = axis =>
        u ** 3 * start[axis] + 3 * u ** 2 * t * control1[axis]
        + 3 * u * t ** 2 * control2[axis] + t ** 3 * end[axis];
      return { x: interpolate("x"), y: interpolate("y") };
    });
  }

  function lengthOf(line) {
    return line.slice(1).reduce((sum, point, index) =>
      sum + Math.hypot(point.x - line[index].x, point.y - line[index].y), 0);
  }

  function packetAt(paths, distance) {
    for (const { line, length } of paths) {
      if (distance > length) {
        distance -= length;
        continue;
      }
      for (let index = 1; index < line.length; index++) {
        const a = line[index - 1];
        const b = line[index];
        const segment = Math.hypot(b.x - a.x, b.y - a.y);
        if (distance <= segment && segment > 0) {
          const ratio = distance / segment;
          return { x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio };
        }
        distance -= segment;
      }
    }
    return null;
  }

  function draw(fromClick = false) {
    cancelAnimationFrame(frame);
    const context = ui.canvas.getContext("2d");
    if (!context) return;
    const { width, height, boxes } = measure();
    if (!width || !height) return;
    const scale = devicePixelRatio || 1;
    ui.canvas.width = Math.ceil(width * scale);
    ui.canvas.height = Math.ceil(height * scale);
    context.setTransform(scale, 0, 0, scale, 0, 0);
    const colors = getComputedStyle(section);
    const passiveColor = colors.getPropertyValue("--sim-passive").trim();
    const activeColor = colors.getPropertyValue("--sim-active").trim();
    const packetColor = colors.getPropertyValue("--paper").trim();
    const passive = passiveLinks.map(([from, to]) => points(from, to, boxes));
    const active = segments(scenario.steps[current].path).map(([from, to]) => {
      const line = points(from, to, boxes);
      return { line, length: lengthOf(line) };
    });
    const total = active.reduce((sum, path) => sum + path.length, 0);

    function stroke(line, color, thickness, arrow) {
      context.strokeStyle = color;
      context.lineWidth = thickness;
      context.lineJoin = "round";
      context.lineCap = "round";
      context.beginPath();
      context.moveTo(line[0].x, line[0].y);
      for (const point of line.slice(1)) context.lineTo(point.x, point.y);
      context.stroke();
      if (!arrow) return;
      const end = line.at(-1);
      const previous = line.at(-2);
      const angle = Math.atan2(end.y - previous.y, end.x - previous.x);
      context.fillStyle = color;
      context.beginPath();
      context.moveTo(end.x, end.y);
      context.lineTo(end.x - 9 * Math.cos(angle - 0.52), end.y - 9 * Math.sin(angle - 0.52));
      context.lineTo(end.x - 9 * Math.cos(angle + 0.52), end.y - 9 * Math.sin(angle + 0.52));
      context.closePath();
      context.fill();
    }

    function paint(packet) {
      context.clearRect(0, 0, width, height);
      for (const line of passive) stroke(line, passiveColor, 1.4, false);
      for (const { line } of active) stroke(line, activeColor, 2.8, true);
      if (!packet) return;
      context.fillStyle = packetColor;
      context.strokeStyle = activeColor;
      context.lineWidth = 2.5;
      context.beginPath();
      context.arc(packet.x, packet.y, 4.5, 0, 2 * Math.PI);
      context.fill();
      context.stroke();
    }

    paint();
    if (!fromClick || motion.matches || !total) return;
    const start = performance.now();
    const duration = Math.max(430, Math.min(1200, total * 3));
    const animate = now => {
      const progress = Math.min(1, (now - start) / duration);
      paint(progress < 1 ? packetAt(active, total * progress) : null);
      if (progress < 1) frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
  }

  function reveal(path) {
    const viewport = ui.viewport.getBoundingClientRect();
    const first = nodes.get(path[0]).card.getBoundingClientRect();
    const bounds = path.map(id => nodes.get(id).card.getBoundingClientRect());
    const left = Math.min(...bounds.map(rect => rect.left));
    const right = Math.max(...bounds.map(rect => rect.right));
    if (left >= viewport.left && right <= viewport.right) return;

    const visibleBounds = right - left + 24 <= viewport.width;
    const target = visibleBounds ? (left + right) / 2 : (first.left + first.right) / 2;
    ui.viewport.scrollTo({
      left: ui.viewport.scrollLeft + target - (viewport.left + viewport.width / 2),
      behavior: motion.matches ? "instant" : "smooth"
    });
  }

  function render(animate = false) {
    const step = scenario.steps[current];
    ui.counter.textContent = `${current + 1} / ${scenario.steps.length}`;
    ui.title.textContent = step.title;
    ui.signal.textContent = step.signal;
    ui.transport.textContent = step.transport;
    ui.detail.textContent = step.detail;
    ui.source.href = step.source;

    for (const [id, { card, role }] of nodes) {
      const index = step.path.indexOf(id);
      let label = "";
      if (index >= 0) {
        if (step.path.length === 1) label = "처리";
        else if (index === 0) label = "출발";
        else if (index === step.path.length - 1) label = "도착";
        else label = "경유";
      }
      card.toggleAttribute("data-active", Boolean(label));
      role.hidden = !label;
      role.textContent = label;
    }

    ui.route.replaceChildren(...step.path.map(id => element("li", "", nodes.get(id).node.title)));
    ui.steps.querySelectorAll("button").forEach((button, index) => {
      if (index === current) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    });
    ui.previous.setAttribute("aria-disabled", String(current === 0));
    ui.next.setAttribute("aria-disabled", String(current === scenario.steps.length - 1));
    ui.play.textContent = playing ? "일시 정지" : "자동 재생";
    ui.panHint.hidden = ui.viewport.scrollWidth <= ui.viewport.clientWidth + 1;

    if (animate) reveal(step.path);
    draw(animate);
  }

  function pause() {
    clearTimeout(timer);
    playing = false;
  }

  function select(index) {
    if (index < 0 || index >= scenario.steps.length) return;
    pause();
    current = index;
    render(true);
  }

  function setScenario(animate) {
    pause();
    scenario = data.scenarios[Number(ui.scenario.value)];
    current = 0;
    passiveLinks = collapseLinks(scenario.steps);
    ui.steps.replaceChildren(...scenario.steps.map((step, index) => {
      const item = element("li", "");
      const button = element("button", "sim-step-button");
      button.type = "button";
      button.append(element("span", "sim-step-number", index + 1), element("span", "", step.title));
      button.addEventListener("click", () => select(index));
      item.append(button);
      return item;
    }));
    render(animate);
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      current++;
      if (current === scenario.steps.length - 1) pause();
      render(true);
      if (playing) schedule();
    }, Number(ui.speed.value));
  }

  ui.scenario.addEventListener("change", () => setScenario(true));
  ui.speed.addEventListener("change", () => { if (playing) schedule(); });
  ui.previous.addEventListener("click", () => select(current - 1));
  ui.next.addEventListener("click", () => select(current + 1));
  ui.reset.addEventListener("click", () => select(0));
  ui.play.addEventListener("click", () => {
    if (playing) {
      pause();
      render();
      return;
    }
    if (current === scenario.steps.length - 1) current = 0;
    playing = true;
    render(true);
    schedule();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && playing) {
      pause();
      render();
    }
  });

  section.hidden = false;
  const link = document.querySelector(`[data-simulation-link] a[href="#${section.id}"]`);
  if (link) link.parentElement.hidden = false;
  setScenario(false);
  const resize = () => {
    ui.panHint.hidden = ui.viewport.scrollWidth <= ui.viewport.clientWidth + 1;
    draw();
  };
  new ResizeObserver(resize).observe(ui.board);
  document.fonts.ready.then(resize);
  window.addEventListener("resize", resize);
  theme.addEventListener("change", resize);
  motion.addEventListener("change", resize);
});
