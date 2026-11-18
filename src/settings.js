/**
 * dsh-photo-skin —— 设置面板。
 *
 * 一套组件挂两个入口（与「滑动变祖」相同的做法）：
 *   - settings.section        → 设置 → 言宝
 *   - plugins.bundle.config   → 侧栏 插件 → 言宝
 *
 * 所有开关即时生效并写入 localStorage，没有「保存」按钮。
 */

import { IMAGES } from "./frames.js";
import { MAX_FRAME } from "./logic.js";

export function createSettingsPanel(React, scope, presenter) {
  const { useState, useEffect, useRef } = React;

  /*
   * 帧 → 照片名。必须除以 (length - 1)：
   * 九张图对应 8 个间隔，除以 9 会让中间每一档都偏移一格，
   * 图例显示的名字与实际背景图对不上。
   */
  const labelAt = (frame) =>
    IMAGES[Math.min(IMAGES.length - 1, Math.max(0, Math.round((frame / MAX_FRAME) * (IMAGES.length - 1))))]?.label ?? "";

  /*
   * 自带的开关组件。
   *
   * 为什么不用 @deepseek-ai/dsh-client-ui-primitives 的 Switch：
   * DSH 的插件开发规范明确要求「不要 require 任何 Harness Client 包」——
   * 这类包随时可能改名或改签名，普通 JS 插件没有类型检查兜底，
   * 一旦它的导出变了，整个 slot 条目会崩掉（rc.5 实测就是这么挂的）。
   * `dsh.client.inject` 里的条目只用于**排序激活**，不保证运行时可 require。
   *
   * 所以这里自写一个：保留用户依赖的 role="switch" + aria-checked 语义，
   * 样式只用 --dsw-alias-* 主题 token。
   */
  function Switch({ checked, disabled, label, onChange }) {
    return React.createElement(
      "button",
      {
        type: "button",
        role: "switch",
        "aria-checked": checked ? "true" : "false",
        "aria-label": label,
        disabled,
        className: "ps-switch",
        "data-checked": checked ? "true" : "false",
        onClick: () => onChange(!checked),
      },
      React.createElement("span", { className: "ps-switch__thumb" }),
    );
  }

  /** 每一行开关。 */
  const ROWS = [
    {
      group: "外观",
      key: "enabled",
      title: "启用言宝",
      description: "关闭后移除背景与配色、滑块和开关，插件本身仍然装在这里，随时可以再打开。",
    },
    {
      group: "外观",
      key: "mask",
      title: "背景遮罩",
      description:
        "压住照片的亮度以保证文字清晰。关掉后人物原样呈现 —— 想要照片最清楚就关它，但亮图上的字可能变难读。",
    },
    {
      group: "外观",
      key: "grain",
      title: "颗粒质感",
      description: "在照片上叠一层极细的胶片颗粒，压掉数码感。",
    },
    {
      group: "外观",
      key: "particles",
      title: "星尘粒子",
      description: "在人物背景上浮起细小的光点，随强度变密。开了「减少动态效果」会自动关闭。",
    },
    {
      group: "外观",
      key: "motion",
      title: "空闲时淡化",
      description:
        "模型闲着时照片淡下去，把注意力让给界面；模型一开工就提亮回来。拖滑块时照片全亮，文字衬底也临时变淡，方便看清人物。",
    },
    {
      group: "强度轴",
      key: "bindEffort",
      title: "绑定思考等级",
      description:
        "开启后，输入框旁的滑块同时修改模型的思考档位（松手时才提交）；上面那条滑块只调外观，所以被限制在当前档位的几张照片之内。关闭则两条滑块都只调外观，不碰模型设置。",
    },
    {
      group: "强度轴",
      key: "fineStops",
      title: "细分停点",
      description:
        "开启后滑块可以停在九个锚点上（外观更细腻），提交时仍取最近的模型档位；关闭则只停在模型档位上。",
    },
    {
      group: "强度轴",
      key: "hideSlider",
      title: "隐藏输入框旁的滑块",
      description: "隐藏后仍然可以用设置页里的滑块调整强度。",
    },
    {
      group: "共存",
      key: "takeoverLiang",
      title: "与「滑动变祖」互斥",
      description:
        "开启时，本皮肤启用会自动把「滑动变祖」的开关关掉，避免两个滑块并排、两套配色打架。关闭后需要你手动停用其中一个。",
    },
  ];

  return function PhotoSkinSettings(props) {
    const snapshot = React.useSyncExternalStore(
      (listener) => scope.subscribe(listener),
      () => scope.getSnapshot(),
    );
    const [pending, setPending] = useState(false);
    const [failed, setFailed] = useState(false);
    const [frame, setFrameState] = useState(() => Math.max(0, presenter.getFrame()));
    const busy = useRef(false);
    const mounted = useRef(true);

    useEffect(() => {
      mounted.current = true;
      return () => {
        mounted.current = false;
      };
    }, []);

    const change = async (key, value) => {
      if (busy.current || !mounted.current) return;
      busy.current = true;
      setPending(true);
      setFailed(false);
      try {
        await scope.update({ [key]: value });
      } catch {
        if (mounted.current) setFailed(true);
      } finally {
        busy.current = false;
        if (mounted.current) setPending(false);
      }
    };

    /*
     * 这条滑块只调外观，改不了模型的思考档位 —— DSH 的设置页插槽不带会话，
     * 拿不到 modelDirectories。所以开启「绑定思考等级」时，把它限制在
     * **当前档位覆盖的那几张照片**之内（区间由输入框旁的滑块写进 scope）。
     *
     * 不限制的话会出现：在这里拖到 low 的照片，界面和输入框旁的滑块都跟过去，
     * 模型却还在 max —— 看起来像"调低了推理"，其实没有。
     * 关掉绑定时不限制，九张图随便挑。
     */
    const bound = snapshot.bindEffort && Array.isArray(snapshot.effortRange);
    const [min, max] = bound ? snapshot.effortRange : [0, MAX_FRAME];

    const onSlide = (value) => {
      const next = Math.min(max, Math.max(min, Number(value)));
      setFrameState(next);
      presenter.setFrame(next);
      /*
       * 必须同时写进 scope —— 只调 presenter.setFrame() 的话，
       * 这个位置只是"眼前的画面"，没有被持久化。一旦输入框旁的滑块
       * 重新渲染（切窗口、换会话都会触发），它会读到旧的 skin.frame
       * 并把画面拽回去，看起来就像"设置被还原了"。
       */
      void scope.setFrame(next).catch(() => undefined);
    };

    /* 档位变了（或开关了绑定）就把滑块收回区间内，不然指针会停在区间外。 */
    useEffect(() => {
      if (!bound) return;
      const clamped = Math.min(max, Math.max(min, frame));
      if (clamped === frame) return;
      setFrameState(clamped);
      presenter.setFrame(clamped);
      void scope.setFrame(clamped).catch(() => undefined);
    }, [bound, min, max, frame, presenter]);

    const groups = [...new Set(ROWS.map((row) => row.group))];

    return React.createElement(
      "div",
      { className: "ps-settings-panel" },

      // 强度预览
      React.createElement(
        "section",
        { className: "ps-settings-panel__group", "aria-label": "强度" },
        React.createElement("h3", { className: "ps-settings-panel__heading" }, "强度"),
        React.createElement(
          "div",
          { className: "ps-settings-panel__preview" },
          React.createElement("input", {
            className: "ps-settings-panel__range",
            type: "range",
            min,
            max,
            step: 1,
            value: Math.min(max, Math.max(min, frame)),
            "aria-label": "皮肤强度",
            onInput: (event) => onSlide(event.currentTarget.value),
          }),
          React.createElement(
            "div",
            { className: "ps-settings-panel__legend" },
            // 两端显示的是滑块真实能到的两头：绑定档位时就是这一档的首尾两张
            React.createElement("span", null, labelAt(min)),
            React.createElement(
              "span",
              { className: "ps-settings-panel__legend-current" },
              labelAt(Math.min(max, Math.max(min, frame))),
            ),
            React.createElement("span", null, labelAt(max)),
          ),
        ),
      ),

      groups.map((group) =>
        React.createElement(
          "section",
          { className: "ps-settings-panel__group", "aria-label": group, key: group },
          React.createElement("h3", { className: "ps-settings-panel__heading" }, group),
          ROWS.filter((row) => row.group === group).map((row) =>
            React.createElement(
              "div",
              { className: "ps-settings-panel__row", key: row.key },
              React.createElement(
                "div",
                { className: "ps-settings-panel__copy" },
                React.createElement("div", { className: "ps-settings-panel__label" }, row.title),
                React.createElement("p", { className: "ps-settings-panel__description" }, row.description),
              ),
              React.createElement(Switch, {
                checked: Boolean(snapshot[row.key]),
                disabled: pending,
                label: row.title,
                onChange: (value) => void change(row.key, value),
              }),
            ),
          ),
        ),
      ),


      failed &&
        React.createElement(
          "p",
          { className: "ps-settings-panel__error", role: "alert" },
          "设置没有保存成功，请检查浏览器是否禁用了本地存储。",
        ),
    );
  };
}