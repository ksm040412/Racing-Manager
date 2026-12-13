// 타이틀 화면: 새 게임(모드 고르기) / 이어하기(저장된 모드로) / 세이브 코드로 불러오기
import { el, box, button, setChildren } from './dom.js';
import { teamById } from './format.js';
import { saveCodeImport } from './save-code.js';

export function renderTitle(ctx) {
  const root = el('div', 'title-screen');
  const logo = box('logo', el('div', 'logo-stripe'), el('h1', 'logo-text', 'Racing Manager'), el('p', 'logo-sub', '레이싱 팀 매니지먼트'));
  const menu = el('div', 'title-menu');
  const extra = el('div', 'title-extra');

  if (ctx.save) {
    const team = teamById(ctx.world, ctx.save.playerTeamId);
    const cont = button('이어하기', () => ctx.continueGame());
    menu.appendChild(cont);
    const mode = ctx.save.mode === 'driver' ? `드라이버 모드 · ${ctx.save.playerDriver.name}${ctx.save.playerDriver.retired ? ' (은퇴)' : ''}` : `감독 모드${ctx.managerClosed ? ' (점검 중)' : ''}`;
    const info = el('p', 'hint center', `${mode} · ${team.name} · ${ctx.save.seasonYear} 시즌 · ${ctx.save.round}/${ctx.world.circuits.length} 라운드 완료`);
    menu.appendChild(info);
  }

  menu.appendChild(button('새 게임', () => ctx.go('modeSelect'), ctx.save ? 'ghost' : 'primary'));
  menu.appendChild(button('명예의 전당', () => ctx.go('hallOfFame'), 'ghost'));
  menu.appendChild(
    button('세이브 코드로 불러오기', () => {
      setChildren(
        extra,
        saveCodeImport(ctx.baseWorld, (save) => ctx.loadFromCode(save)),
      );
      extra.querySelector('textarea').focus();
    }, 'ghost'),
  );

  if (ctx.loadError) menu.appendChild(el('p', 'error-text center', ctx.loadError));
  if (!ctx.storageOk) {
    menu.appendChild(el('p', 'warning-text center', '이 브라우저에서는 자동 저장이 안 돼요(사생활 보호 모드 등). 세이브 코드로 백업해 주세요.'));
  }

  const footer = el('p', 'title-footer');
  const link = el('a', null, '레이스 엔진 테스트');
  link.href = 'sim-test.html';
  footer.appendChild(link);

  root.append(logo, menu, extra, footer);
  return root;
}
