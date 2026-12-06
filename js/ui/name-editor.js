// 이름 편집기 (설정 화면 안): 팀 이름·색상, 드라이버 이름을 바꾼다. 바꾼 내용은 세이브에 저장된다.
// 검사·저장은 js/sim/career.js(renameTeam, renameDriver)가 한다.
import { el, box, button, setChildren, toast } from './dom.js';
import { teamTag } from './widgets.js';
import { NAME_MAX, originalDriverName, teamOfDriver } from '../sim/career.js';

export function nameEditor(ctx) {
  const panel = box('panel name-editor');
  panel.appendChild(el('h2', 'panel-title', '이름 편집기'));
  panel.appendChild(el('p', 'hint', `팀 이름·색상과 드라이버 이름을 바꿀 수 있어요(${NAME_MAX}글자까지). 바꾼 내용은 세이브에 함께 저장되고, 세이브 코드로 옮겨도 그대로예요. 지난 시즌 기록과 오프시즌 소식은 그때 이름으로 남아요.`));
  const tabs = box('seg sub-tabs');
  const body = el('div');
  const opts = [['teams', '팀'], ['drivers', '드라이버']];
  const btns = {};
  const show = (id) => {
    ctx.nameTab = id;
    for (const [k] of opts) btns[k].className = `seg-btn${k === id ? ' seg-on' : ''}`;
    setChildren(body, ...(id === 'teams' ? teamRows(ctx, () => show('teams')) : driverRows(ctx, () => show('drivers'))));
  };
  for (const [id, label] of opts) {
    const b = el('button', 'seg-btn', label);
    b.type = 'button';
    b.addEventListener('click', () => show(id));
    btns[id] = b;
    tabs.appendChild(b);
  }
  panel.appendChild(tabs);
  panel.appendChild(body);
  show(ctx.nameTab === 'drivers' ? 'drivers' : 'teams');
  return panel;
}

function textInput(value, label) {
  const input = el('input', 'name-input');
  input.type = 'text';
  input.value = value;
  input.maxLength = NAME_MAX;
  input.setAttribute('aria-label', label);
  // 아이패드 자동 수정·첫 글자 대문자·맞춤법 밑줄이 이름을 바꾸지 않게
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('autocorrect', 'off');
  input.setAttribute('autocapitalize', 'off');
  input.spellcheck = false;
  return input;
}

function teamRows(ctx, redraw) {
  const rows = [];
  for (const t of ctx.world.teams) {
    const base = ctx.baseWorld.teams.find((x) => x.id === t.id);
    const changed = t.name !== base.name || t.color.toLowerCase() !== base.color.toLowerCase();
    const name = textInput(t.name, `${base.name} 팀 이름`);
    const color = el('input', 'color-input');
    color.type = 'color';
    color.value = t.color;
    color.setAttribute('aria-label', `${base.name} 팀 색상`);
    const save = button('저장', () => {
      if (ctx.renameTeam(t.id, name.value, color.value)) {
        toast('팀 이름을 저장했어요');
        redraw();
      } else toast(`이름은 1~${NAME_MAX}글자로 적어 주세요`);
    }, 'primary');
    const row = box('name-row');
    row.appendChild(box('name-label', teamTag(t), changed ? el('span', 'name-orig', `원래: ${base.name}`) : el('span', 'name-orig', '')));
    const actions = box('name-actions', color, name, save);
    if (changed) {
      actions.appendChild(button('원래대로', () => {
        ctx.renameTeam(t.id, null, null, true);
        toast('원래 이름으로 돌렸어요');
        redraw();
      }, 'ghost'));
    }
    row.appendChild(actions);
    rows.push(row);
  }
  return rows;
}

function driverRows(ctx, redraw) {
  const { world } = ctx;
  const rows = [];
  // 팀 순서대로, 그다음 무소속
  const ordered = [];
  for (const t of world.teams) for (const id of t.driverIds) ordered.push(id);
  for (const d of world.drivers) if (!ordered.includes(d.id)) ordered.push(d.id);
  for (const id of ordered) {
    const d = world.drivers.find((x) => x.id === id);
    const teamId = teamOfDriver(world, id);
    const team = teamId ? world.teams.find((t) => t.id === teamId) : null;
    const orig = originalDriverName(ctx.baseWorld, id);
    const name = textInput(d.name, `${d.name} 이름`);
    const save = button('저장', () => {
      if (ctx.renameDriver(id, name.value)) {
        toast('드라이버 이름을 저장했어요');
        redraw();
      } else toast(`이름은 1~${NAME_MAX}글자로 적어 주세요`);
    }, 'primary');
    const row = box('name-row');
    row.appendChild(box('name-label',
      team ? teamTag(team, d.name) : box('team-tag', el('span', 'dot dot-free'), document.createTextNode(d.name)),
      el('span', 'name-orig', `${team ? team.name : '무소속'}${orig && orig !== d.name ? ` · 원래: ${orig}` : ''}`)));
    const actions = box('name-actions', name, save);
    if (orig && orig !== d.name) {
      actions.appendChild(button('원래대로', () => {
        ctx.renameDriver(id, orig);
        toast('원래 이름으로 돌렸어요');
        redraw();
      }, 'ghost'));
    }
    row.appendChild(actions);
    rows.push(row);
  }
  return rows;
}
