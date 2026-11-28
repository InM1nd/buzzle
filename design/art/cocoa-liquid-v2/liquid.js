const glass = new Image();
glass.src = "../../../assets/art/cocoa/mug_glass.webp";
const slider = document.querySelector("#angle");
const angleValue = document.querySelector("#angle-value");

const colors = [
  { body: [128, 66, 37], shine: [224, 148, 90], shade: [64, 27, 19] },
  { body: [232, 147, 31], shine: [255, 208, 106], shade: [148, 67, 16] },
  { body: [73, 130, 77], shine: [140, 199, 125], shade: [32, 69, 47] },
];
const vessel = [
  [65, 39], [172, 39], [177, 51], [179, 72], [179, 201],
  [176, 216], [169, 223], [157, 225], [78, 225], [65, 221],
  [59, 211], [57, 198], [58, 73], [61, 51],
];
const pivot = [116, 131];
const sceneSize = 300;
const fill = [0.25, 0.50, 0.75];

function rgb(color) {
  return "rgb(" + color.join(",") + ")";
}

function mix(a, b, weight) {
  return rgb(a.map((v, i) => Math.round(v + (b[i] - v) * weight)));
}

function rotate(theta) {
  const angle = theta * Math.PI / 180;
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  return ([x, y]) => [
    125 + (x - pivot[0]) * cos - (y - pivot[1]) * sin,
    142 + (x - pivot[0]) * sin + (y - pivot[1]) * cos,
  ];
}

function area(points) {
  return Math.abs(points.reduce((total, [x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length];
    return total + x*ny - y*nx;
  }, 0)) / 2;
}

function slice(points, height) {
  const bottom = [];
  const edges = [];
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length];
    const inside = a[1] >= height;
    if (inside) bottom.push(a);
    if (inside === (b[1] >= height)) return;
    const fraction = (height - a[1]) / (b[1] - a[1]);
    const intersection = [a[0] + fraction * (b[0] - a[0]), height];
    bottom.push(intersection);
    edges.push(intersection[0]);
  });
  return { bottom, edges };
}

function level(points, fraction) {
  const bounds = points.map(p => p[1]);
  const target = fraction * area(points);
  let upper = Math.min(...bounds);
  let lower = Math.max(...bounds);
  for (let step = 0; step < 19; step++) {
    const mid = (upper + lower) / 2;
    if (area(slice(points, mid).bottom) > target) upper = mid;
    else lower = mid;
  }
  const y = (upper + lower) / 2;
  const { edges } = slice(points, y);
  return { left: Math.min(...edges), right: Math.max(...edges), y };
}

function front(context, section, bend, farY) {
  const { left, right, y } = section;
  context.beginPath();
  context.moveTo(-150, y);
  context.lineTo(left, y);
  context.quadraticCurveTo((left + right) / 2, y + bend * 2, right, y);
  context.lineTo(430, y);
  context.lineTo(430, farY);
  context.lineTo(-150, farY);
  context.closePath();
}

function illuminatedBody(context, paint, toScene) {
  const [x1, y1] = toScene([60, 120]);
  const [x2, y2] = toScene([181, 120]);
  const sideLight = context.createLinearGradient(x1, y1, x2, y2);
  sideLight.addColorStop(0, rgb(paint.shade));
  sideLight.addColorStop(0.14, mix(paint.body, paint.shade, 0.38));
  sideLight.addColorStop(0.30, mix(paint.body, paint.shine, 0.67));
  sideLight.addColorStop(0.54, rgb(paint.body));
  sideLight.addColorStop(0.80, mix(paint.body, paint.shine, 0.18));
  sideLight.addColorStop(1, rgb(paint.shade));
  return sideLight;
}

function drawSurface(context, { left, right, y }, paint, depth) {
  const width = right - left;
  const cx = (left + right) / 2;
  const surfaceLight = context.createLinearGradient(cx, y-depth, cx, y+depth);
  surfaceLight.addColorStop(0, mix(paint.shine, paint.shade, 0.42));
  surfaceLight.addColorStop(0.45, rgb(paint.body));
  surfaceLight.addColorStop(1, mix(paint.shine, [255, 241, 204], 0.26));
  context.beginPath();
  context.ellipse(cx, y, width/2, depth, 0, 0, Math.PI * 2);
  context.fillStyle = surfaceLight;
  context.fill();
  context.strokeStyle = mix(paint.shine, paint.shade, 0.27);
  context.lineWidth = 0.95;
  context.stroke();
  context.beginPath();
  context.ellipse(cx-width*.12, y+depth*.19, width*.27, depth*.40, 0, .18, Math.PI*.78);
  context.strokeStyle = "rgba(255, 240, 205, .73)";
  context.lineWidth = 1.9;
  context.lineCap = "round";
  context.stroke();
}

function drawCanvas(id, theta, withSurface) {
  const canvas = document.getElementById(id);
  const scale = Math.max(2, devicePixelRatio);
  canvas.width = sceneSize * scale;
  canvas.height = sceneSize * scale;
  const context = canvas.getContext("2d");
  context.scale(scale, scale);
  const toScene = rotate(theta);
  const points = vessel.map(toScene);
  const cuts = fill.map(fraction => level(points, fraction));
  const farY = Math.max(...points.map(point => point[1])) + 1;

  context.save();
  context.beginPath();
  points.forEach(([x, y], i) => i ? context.lineTo(x, y) : context.moveTo(x, y));
  context.closePath();
  context.clip();
  for (let i = cuts.length - 1; i >= 0; i--) {
    const cut = cuts[i];
    const paint = colors[i];
    const bend = withSurface ? (i === cuts.length - 1 ? 10 : 4) : 0;
    front(context, cut, bend, farY);
    context.fillStyle = withSurface ? illuminatedBody(context, paint, toScene) : rgb(paint.body);
    context.fill();
    if (withSurface && i < cuts.length - 1) {
      context.beginPath();
      context.moveTo(cut.left, cut.y);
      context.quadraticCurveTo((cut.left + cut.right) / 2, cut.y + bend * 2, cut.right, cut.y);
      context.strokeStyle = mix(paint.shine, paint.body, .22);
      context.lineWidth = 1.25;
      context.stroke();
    }
  }
  if (withSurface) drawSurface(context, cuts.at(-1), colors.at(-1), 10);
  context.restore();

  const glyphs = ["●", "◆", "▲"];
  context.fillStyle = "rgba(255, 240, 213, .9)";
  context.font = "800 11px system-ui";
  context.textAlign = "center";
  context.textBaseline = "middle";
  cuts.forEach((cut, i) => {
    const lower = i === 0 ? farY : cuts[i - 1].y;
    const y = cut.y + (lower - cut.y) * .54;
    const center = slice(points, y).edges;
    context.fillText(glyphs[i], (Math.min(...center) + Math.max(...center)) / 2, y);
  });

  context.save();
  context.translate(125, 142);
  context.rotate(theta * Math.PI / 180);
  context.drawImage(glass, -pivot[0], -pivot[1], 256, 256);
  context.restore();
}

function drawTilt() {
  const angle = Number(slider.value);
  angleValue.value = angle + "°";
  drawCanvas("tilt", angle, true);
  drawCanvas("small-tilt", angle, true);
}

glass.decode().then(() => {
  drawCanvas("flat", 0, false);
  drawCanvas("small-flat", 0, false);
  drawCanvas("surface", 0, true);
  drawCanvas("small-surface", 0, true);
  drawTilt();
  slider.addEventListener("input", drawTilt);
  document.body.dataset.ready = "true";
});
