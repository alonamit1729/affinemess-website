// A stand-in for SageMathCell in Playwright tests (node). The Analyzer talks to it as its embedded cells do:
// POST /kernel, then one SockJS websocket carrying Jupyter messages prefixed "<kernel id>/channels,".
//   await mockSageCell(page, code => ({ success: true, stdout: '...', stderr: '' }))   (the answer may be a promise)
// opts.silentFirst = n: the first n connections open and then say nothing, as the real server sometimes does.
module.exports = async function mockSageCell(target, answer, opts = {}) {
  let silent = opts.silentFirst || 0;
  await target.route('https://sagecell.sagemath.org/kernel', r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ id: 'test-kernel', ws_url: 'wss://sagecell.sagemath.org/' }) }));
  await target.routeWebSocket(/^wss:\/\/sagecell\.sagemath\.org\/sockjs\/\d+\/\w+\/websocket$/, ws => {
    if (silent > 0) { silent--; ws.send('o'); return; }
    ws.onMessage(async data => {
      const frame = JSON.parse(String(data))[0], at = frame.indexOf(','), pre = frame.slice(0, at + 1), req = JSON.parse(frame.slice(at + 1));
      const say = (msg_type, content, channel = 'iopub') => ws.send('a' + JSON.stringify([pre + JSON.stringify({ header: { msg_type }, parent_header: { msg_id: req.header.msg_id }, channel, content })]));
      const a = await answer(req.content.code);
      if (a.stdout) say('stream', { name: 'stdout', text: a.stdout });
      if (a.stderr) say('stream', { name: 'stderr', text: a.stderr });
      if (!a.success) say('error', { ename: 'Error', evalue: 'the computation failed', traceback: [] });
      say('execute_reply', { status: a.success ? 'ok' : 'error' }, 'shell'); say('status', { execution_state: 'idle' });
    });
    ws.send('o');
  });
};
