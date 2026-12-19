'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { app, BrowserWindow, ipcMain } = require('electron');

app.disableHardwareAcceleration();

async function main() {
  const hook = fs.readFileSync(path.join(__dirname, 'valor-hook.js'), 'utf8');
  ipcMain.on('extensions:getSampleToolsBundleSync', (event) => {
    event.returnValue = { viHookCode: hook };
  });

  const html = `<!doctype html><body><template id="fixture"><div id="modal" class="hidden"></div>
    <div id="rrpOv"><button data-rr="x">Fechar</button></div>
    <div id="nhOv"><button data-nh="skip">Fechar</button></div>
    <div id="tut"><div class="tut-card"><button data-tut="skip">Pular tutorial</button></div></div>
    </template><script>
      window.steps = [];
      const check = (name, element) => steps.push([name, getComputedStyle(element).visibility]);
      const fixture = document.querySelector('#fixture').content;
      const modal = fixture.querySelector('#modal');
      const card = fixture.querySelector('.tut-card');
      const avatar = fixture.querySelector('#rrpOv');
      const hero = fixture.querySelector('#nhOv');
      avatar.querySelector('button').onclick = () => { check('avatar', avatar); avatar.remove(); };
      let heroClicks = 0;
      hero.querySelector('button').onclick = () => {
        check('herói', hero);
        if (++heroClicks === 2) hero.remove();
      };
      card.querySelector('button').onclick = () => {
        check('boas-vindas', card);
        card.innerHTML = '<div class="tut-gift"></div><button data-tut="next">Abrir o baú</button>';
        card.querySelector('button').onclick = () => {
          check('primeiro baú', card);
          setTimeout(() => {
            document.querySelector('#tut').hidden = true;
            modal.classList.remove('hidden');
            modal.innerHTML = '<canvas id="chestCv"></canvas><div id="chestResult"></div><div id="chestBtns"></div>';
            modal.querySelector('canvas').onclick = () => {
              check('animação', modal);
              setTimeout(() => {
                modal.querySelector('#chestResult').classList.add('tut-lock');
                modal.querySelector('#chestBtns').innerHTML = '<button data-act="closeModal">Continuar</button>';
                modal.querySelector('button').onclick = () => {
                  check('resultado do baú', modal);
                  modal.innerHTML = '<div class="tut-end"><button data-act="closeModal">Continuar</button></div>';
                  modal.querySelector('button').onclick = () => {
                    check('recompensa', modal);
                    modal.innerHTML = '<button data-act="closeModal">Fechar confirmação comum</button>';
                    requestAnimationFrame(() => {
                      check('confirmação comum', modal);
                      modal.innerHTML = '<canvas id="chestCv"></canvas><div id="chestBtns"><button data-act="closeModal">Fechar baú comum</button></div>';
                      card.parentElement.hidden = false;
                      card.innerHTML = '<button data-tut="skip">Fechar guia</button>';
                      card.querySelector('button').onclick = () => {
                        check('guia de menu', card);
                        card.parentElement.hidden = true;
                      };
                      requestAnimationFrame(() => {
                        check('baú comum', modal);
                        window.done = true;
                      });
                    });
                  };
                };
              }, 20);
            };
          }, 20);
        };
      };
      document.body.append(fixture);
    </script>`;
  const server = http.createServer((_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(html);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      backgroundThrottling: false,
      preload: path.join(__dirname, '..', 'guest-preload.js')
    }
  });
  try {
    await win.loadURL(`http://127.0.0.1:${server.address().port}/?viTeste=1`);
    const steps = await win.webContents.executeJavaScript(`
      new Promise((resolve) => {
        const deadline = performance.now() + 3000;
        const timer = setInterval(() => {
          if (window.done || performance.now() >= deadline) {
            clearInterval(timer);
            resolve(window.steps);
          }
        }, 20);
      })
    `);
    assert.deepEqual(steps, [
      ['avatar', 'hidden'], ['herói', 'hidden'], ['herói', 'hidden'],
      ['boas-vindas', 'hidden'], ['primeiro baú', 'hidden'], ['animação', 'hidden'],
      ['resultado do baú', 'hidden'], ['recompensa', 'hidden'],
      ['confirmação comum', 'visible'], ['guia de menu', 'hidden'], ['baú comum', 'visible']
    ]);
    console.log('ok  fluxo do tutorial oculto no preload do Electron');
  } finally {
    win.destroy();
    server.close();
  }
}

app.whenReady().then(main).then(() => app.exit(0), (error) => {
  console.error(error);
  app.exit(1);
});
