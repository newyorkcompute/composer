/** Ways to use Composer's window. Controls are found by role and name, as a screen reader does. */

export const find = (role, name) => `::-p-aria([name="${name}"][role="${role}"])`;

/** Clicks through the DOM, since a tooltip can sit over the point a mouse would hit. */
export async function press(page, role, name) {
  const control = await page.waitForSelector(find(role, name), { visible: true });
  await control.focus();
  await control.evaluate((element) => element.click());
}

export async function pointAt(page, selector, options) {
  const target = await page.waitForSelector(selector, { visible: true });
  await target.click(options);
}

/** Drops a file on a control. */
export async function dropFileOn(page, selector, { name, type, bytes }) {
  const target = await page.waitForSelector(selector, { visible: true });
  await target.evaluate(
    (element, fileName, fileType, base64) => {
      const content = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([content], fileName, { type: fileType }));
      for (const eventType of ["dragenter", "dragover", "drop"]) {
        element.dispatchEvent(
          new DragEvent(eventType, { bubbles: true, cancelable: true, dataTransfer }),
        );
      }
    },
    name,
    type,
    bytes.toString("base64"),
  );
}

/** Drops a file below the last track, where it makes a new one. `at` is "middle" or "start". */
export async function dropFile(page, { name, type, bytes }, at = "middle") {
  await page.evaluate(
    (fileName, fileType, base64, position) => {
      const content = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([content], fileName, { type: fileType }));
      const target = document.querySelector(".editor-arrangement-workspace");
      const box = target.getBoundingClientRect();
      const songStart = target
        .querySelector(".editor-clip-scroll-wrap")
        .getBoundingClientRect().x;
      for (const eventType of ["dragenter", "dragover", "drop"]) {
        target.dispatchEvent(
          new DragEvent(eventType, {
            bubbles: true,
            cancelable: true,
            dataTransfer,
            clientX: position === "start" ? songStart + 1 : box.x + box.width / 2,
            clientY: box.bottom - 80,
          }),
        );
      }
    },
    name,
    type,
    bytes.toString("base64"),
    at,
  );
}
