import type { Editor } from '@tiptap/core';
import { memo, useEffect, useRef, useState } from '../../../lib/teact/teact';

import type { IconName } from '../../../types/icons';
import type { RegularLangKey } from '../../../types/language';

import { requestMeasure, requestMutation } from '../../../lib/fasterdom/fasterdom';
import { IS_IOS } from '../../../util/browser/windowEnvironment';
import buildClassName from '../../../util/buildClassName';
import { isRichEditorBlockquoteActive } from '../../ui/textInput/richEditorFormatting';

import useLang from '../../../hooks/useLang';
import useLastCallback from '../../../hooks/useLastCallback';

import Icon from '../../common/icons/Icon';
import Portal from '../../ui/Portal';

import styles from './TouchFormatMenu.module.scss';

type EditorRange = { from: number; to: number };

type OwnProps = {
  editor: Editor;
  range: EditorRange;
  onClose: NoneToVoidFunction;
};

type FormatId = 'blockquote' | 'spoiler' | 'bold' | 'italic' | 'underline' | 'strike' | 'code';

type FormatItem = {
  id: FormatId;
  icon: IconName;
  labelKey: RegularLangKey;
};

const MENU_EDGE_PX = 12;
const MENU_GAP_PX = 8;
const TAP_MOVE_PX = 8;
const MENU_ROW_PX = 44;
const MAX_MENU_ROWS = 5;
const CLICK_SUPPRESS_MS = 400;

const FORMAT_ITEMS: FormatItem[] = [
  { id: 'blockquote', icon: 'blockquote', labelKey: 'RichEditorBlockquote' },
  { id: 'spoiler', icon: 'spoiler-text', labelKey: 'ComposerSpoiler' },
  { id: 'bold', icon: 'bold', labelKey: 'ComposerBold' },
  { id: 'italic', icon: 'italic', labelKey: 'ComposerItalic' },
  { id: 'underline', icon: 'underlined', labelKey: 'ComposerUnderline' },
  { id: 'strike', icon: 'strikethrough', labelKey: 'ComposerStrike' },
  { id: 'code', icon: 'monospace', labelKey: 'ComposerMonospace' },
];

const MARK_NAME_BY_FORMAT_ID: Partial<Record<FormatId, string>> = {
  spoiler: 'spoiler',
  bold: 'bold',
  italic: 'italic',
  underline: 'underline',
  strike: 'strike',
  code: 'code',
};

type MenuLayer = 'root' | 'format';

type MenuDrag = {
  pointerId: number;
  x: number;
  y: number;
  scrollTop: number;
  moved: boolean;
  scroller?: HTMLElement;
};

const TouchFormatMenu = ({
  editor,
  range,
  onClose,
}: OwnProps) => {
  const lang = useLang();
  const rootRef = useRef<HTMLDivElement>();
  const dragRef = useRef<MenuDrag>();
  const [menuLayer, setMenuLayer] = useState<MenuLayer>('root');

  const handleClose = useLastCallback(() => {
    onClose();
  });

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node) || rootRef.current?.contains(target)) {
        return;
      }
      const editorDom = getMountedEditorDom(editor);
      if (editorDom?.contains(target)) {
        return;
      }
      handleClose();
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    return () => document.removeEventListener('pointerdown', handlePointerDown, true);
  }, [editor, handleClose]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) {
      return undefined;
    }

    const placeMenu = () => {
      requestMeasure(() => {
        const menu = rootRef.current;
        const point = readComposerPoint(editor, range);
        if (!menu || !point) {
          return;
        }

        // Client rects and fixed offsets can have different origins while the keyboard pans the viewport.
        // The menu's own rect gives the difference. Fixed offsets are relative to the layout viewport.
        const menuRect = menu.getBoundingClientRect();
        const originX = menuRect.left - (Number.parseFloat(menu.style.left) || 0);
        const originY = menuRect.top - (Number.parseFloat(menu.style.top) || 0);
        const viewport = window.visualViewport;
        const shiftX = viewport?.offsetLeft || 0;
        const shiftY = viewport?.offsetTop || 0;
        const viewWidth = viewport?.width || window.innerWidth;
        const anchorLeft = point.x - originX;
        const anchorTop = point.y - originY;
        const visibleTop = shiftY + MENU_EDGE_PX;
        const visibleLeft = shiftX + MENU_EDGE_PX;
        const spaceAbove = anchorTop - MENU_GAP_PX - visibleTop;
        const heightCap = MENU_ROW_PX * MAX_MENU_ROWS;
        const menuHeight = Math.min(menu.scrollHeight, heightCap, Math.max(spaceAbove, MENU_ROW_PX));
        const menuWidth = menu.offsetWidth;
        let left = anchorLeft;
        let top = anchorTop - MENU_GAP_PX - menuHeight;

        if (top < visibleTop) {
          top = visibleTop;
        }
        if (left + menuWidth > shiftX + viewWidth - MENU_EDGE_PX) {
          left = shiftX + viewWidth - menuWidth - MENU_EDGE_PX;
        }
        if (left < visibleLeft) {
          left = visibleLeft;
        }

        requestMutation(() => {
          menu.style.left = `${left}px`;
          menu.style.top = `${top}px`;
          menu.style.maxHeight = `${menuHeight}px`;
          menu.style.visibility = 'visible';
        });
      });
    };

    placeMenu();
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', placeMenu);
    viewport?.addEventListener('scroll', placeMenu);
    return () => {
      viewport?.removeEventListener('resize', placeMenu);
      viewport?.removeEventListener('scroll', placeMenu);
    };
  }, [editor, menuLayer, range]);

  const handleCopy = useLastCallback(() => {
    const text = editor.state.doc.textBetween(range.from, range.to, '\n');
    const domSelection = window.getSelection();
    const copied = Boolean(domSelection && !domSelection.isCollapsed && document.execCommand('copy'));
    if (!copied) {
      void navigator.clipboard?.writeText(text);
    }
  });

  const handleCut = useLastCallback(() => {
    handleCopy();
    editor.chain().focus().setTextSelection(range).deleteSelection().run();
    handleClose();
  });

  const handlePaste = useLastCallback(() => {
    void navigator.clipboard?.readText().then((text) => {
      if (!text || editor.isDestroyed) {
        return;
      }
      editor.chain().focus().setTextSelection(range).insertContent(text).run();
      handleClose();
    }).catch(() => {
      document.execCommand('paste');
    });
  });

  const handleSelectAll = useLastCallback(() => {
    editor.chain().focus().selectAll().run();
  });

  const applyFormat = useLastCallback((formatId: string) => {
    if (editor.isDestroyed) {
      return;
    }

    const chain = editor.chain().focus().setTextSelection(range);
    if (formatId === 'blockquote') {
      chain.toggleSelectionBlockquote().run();
      hideIosCallout(editor);
      return;
    }
    if (formatId === 'code') {
      chain.toggleSelectionCode().run();
      hideIosCallout(editor);
      return;
    }

    const markName = MARK_NAME_BY_FORMAT_ID[formatId as FormatId];
    const mark = markName ? editor.schema.marks[markName] : undefined;
    if (!mark || !markName) {
      return;
    }
    if (editor.state.doc.rangeHasMark(range.from, range.to, mark)) {
      chain.unsetMark(markName).run();
    } else {
      chain.setMark(markName).run();
    }
    hideIosCallout(editor);
  });

  const runAction = useLastCallback((action: string) => {
    if (action === 'cut') {
      handleCut();
      return;
    }
    if (action === 'copy') {
      handleCopy();
      return;
    }
    if (action === 'paste') {
      handlePaste();
      return;
    }
    if (action === 'select-all') {
      handleSelectAll();
      return;
    }
    if (action === 'open-format') {
      setMenuLayer('format');
      return;
    }
    if (action === 'back') {
      setMenuLayer('root');
      return;
    }
    if (action.startsWith('format:')) {
      applyFormat(action.slice('format:'.length));
    }
  });

  const handleMenuPointerDown = useLastCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    const menu = rootRef.current;
    const list = event.target instanceof Element ? event.target.closest('[data-format-list]') : undefined;
    const scroller = list instanceof HTMLElement ? list : menu;
    dragRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      scrollTop: scroller?.scrollTop || 0,
      moved: false,
      scroller,
    };
    try {
      menu?.setPointerCapture(event.pointerId);
    } catch (err) {
      // Pointer capture is unavailable until the menu is shown
    }
  });

  const handleMenuPointerMove = useLastCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const menu = rootRef.current;
    if (!drag || !menu || drag.pointerId !== event.pointerId) {
      return;
    }

    const deltaX = event.clientX - drag.x;
    const deltaY = event.clientY - drag.y;
    if (Math.abs(deltaX) > TAP_MOVE_PX || Math.abs(deltaY) > TAP_MOVE_PX) {
      drag.moved = true;
    }
    if (drag.moved && drag.scroller) {
      drag.scroller.scrollTop = drag.scrollTop - deltaY;
    }
  });

  const finishMenuPointer = useLastCallback((event: React.PointerEvent<HTMLDivElement>, shouldActivate: boolean) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    dragRef.current = undefined;
    const menu = rootRef.current;
    if (menu?.hasPointerCapture(event.pointerId)) {
      menu.releasePointerCapture(event.pointerId);
    }
    if (!shouldActivate || drag.moved) {
      return;
    }

    const hitTarget = document.elementFromPoint(event.clientX, event.clientY);
    const button = hitTarget instanceof Element ? hitTarget.closest('button') : undefined;
    const action = button instanceof HTMLButtonElement ? button.dataset.action : undefined;
    if (!action || !button || !menu?.contains(button)) {
      return;
    }
    suppressNextClick();
    runAction(action);
  });

  const handleMenuPointerUp = useLastCallback((event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    finishMenuPointer(event, true);
  });

  const handleMenuPointerCancel = useLastCallback((event: React.PointerEvent<HTMLDivElement>) => {
    finishMenuPointer(event, false);
  });

  function renderFormatItem(item: FormatItem) {
    const isActive = isFormatItemActive(editor, range, item.id);
    return (
      <button
        key={item.id}
        type="button"
        className={buildClassName(styles.item, styles.formatOption, isActive && styles.active)}
        data-action={`format:${item.id}`}
      >
        <Icon name={item.icon} className={styles.itemIcon} />
        {lang(item.labelKey)}
        {isActive && <Icon name="check" className={styles.check} />}
      </button>
    );
  }

  return (
    <Portal>
      <div
        ref={rootRef}
        className={styles.root}
        role="menu"
        onPointerDown={handleMenuPointerDown}
        onPointerMove={handleMenuPointerMove}
        onPointerUp={handleMenuPointerUp}
        onPointerCancel={handleMenuPointerCancel}
      >
        {menuLayer === 'root' ? (
          <>
            <button type="button" className={styles.item} data-action="cut">
              {lang('ComposerCut')}
            </button>
            <button type="button" className={styles.item} data-action="copy">
              {lang('Copy')}
            </button>
            <button type="button" className={styles.item} data-action="paste">
              {lang('ComposerPaste')}
            </button>
            <button type="button" className={styles.item} data-action="select-all">
              {lang('ContextMenuItemSelectAll')}
            </button>
            <button type="button" className={styles.item} data-action="open-format">
              {lang('ComposerFormat')}
              <Icon name="arrow-right" className={styles.check} />
            </button>
          </>
        ) : (
          <>
            <button type="button" className={styles.item} data-action="back">
              <Icon name="arrow-left" className={styles.itemIcon} />
              {lang('Back')}
            </button>
            <div className={styles.formatList} data-format-list>
              {FORMAT_ITEMS.map(renderFormatItem)}
            </div>
          </>
        )}
      </div>
    </Portal>
  );
};

export default memo(TouchFormatMenu);

function hideIosCallout(editor: Editor) {
  if (!IS_IOS || editor.isDestroyed || editor.state.selection.empty) {
    return;
  }
  const dom = getMountedEditorDom(editor);
  if (!dom) {
    return;
  }
  const { from, to, head } = editor.state.selection;
  dom.style.setProperty('-webkit-user-select', 'none');
  dom.style.setProperty('user-select', 'none');
  editor.chain().setTouchFormatHighlight({ from, to }).setTextSelection(head).run();
}

function suppressNextClick() {
  const handleClick = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    removeSuppress();
  };
  const timeoutId = window.setTimeout(removeSuppress, CLICK_SUPPRESS_MS);
  function removeSuppress() {
    window.clearTimeout(timeoutId);
    document.removeEventListener('click', handleClick, true);
  }
  document.addEventListener('click', handleClick, true);
}

function readComposerPoint(editor: Editor, range: EditorRange) {
  const dom = getMountedEditorDom(editor);
  if (!dom) {
    return undefined;
  }

  const editorRect = dom.getBoundingClientRect();
  try {
    const pos = Math.max(0, Math.min(range.from, editor.state.doc.content.size));
    const coords = editor.view.coordsAtPos(pos);
    const isInsideEditor = coords.bottom >= editorRect.top - 8 && coords.top <= editorRect.bottom + 8;
    if (isInsideEditor) {
      return { x: coords.left, y: coords.top };
    }
  } catch (err) {
    // The position is not laid out in the mounted editor yet
  }

  return { x: editorRect.left, y: editorRect.top };
}

function getMountedEditorDom(editor: Editor) {
  if (editor.isDestroyed) {
    return undefined;
  }

  try {
    return editor.view.dom;
  } catch (err) {
    return undefined;
  }
}

function isFormatItemActive(editor: Editor, range: EditorRange, formatId: FormatId) {
  const docSize = editor.state.doc.content.size;
  if (range.from < 0 || range.to > docSize || range.from >= range.to) {
    return false;
  }
  if (formatId === 'blockquote') {
    return isRichEditorBlockquoteActive(editor, range, false);
  }

  const markName = MARK_NAME_BY_FORMAT_ID[formatId];
  const mark = markName ? editor.schema.marks[markName] : undefined;
  if (mark && editor.state.doc.rangeHasMark(range.from, range.to, mark)) {
    return true;
  }

  if (formatId !== 'code') {
    return false;
  }

  let isCodeBlock = false;
  editor.state.doc.nodesBetween(range.from, range.to, (node) => {
    isCodeBlock = isCodeBlock || node.type.name === 'codeBlock';
  });
  return isCodeBlock;
}
