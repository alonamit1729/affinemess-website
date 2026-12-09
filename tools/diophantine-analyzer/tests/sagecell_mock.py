# A stand-in for SageMathCell in Playwright tests (Python, async). The Analyzer talks to it as its embedded cells do:
# POST /kernel, then one SockJS websocket carrying Jupyter messages prefixed "<kernel id>/channels,".
#   await mock_sagecell(page_or_context, answer)    answer(code) -> {"success", "stdout", "stderr"}, may be async
import asyncio, inspect, json, re

async def mock_sagecell(target, answer):
    async def kernel(route):
        await route.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'},
                            body=json.dumps({'id': 'test-kernel', 'ws_url': 'wss://sagecell.sagemath.org/'}))
    await target.route('https://sagecell.sagemath.org/kernel', kernel)

    def socket(ws):
        async def reply(data):
            frame = json.loads(data)[0]; at = frame.index(','); pre = frame[:at + 1]; req = json.loads(frame[at + 1:])
            def say(msg_type, content, channel='iopub'):
                ws.send('a' + json.dumps([pre + json.dumps({'header': {'msg_type': msg_type}, 'parent_header': {'msg_id': req['header']['msg_id']}, 'channel': channel, 'content': content})]))
            a = answer(req['content']['code'])
            if inspect.isawaitable(a): a = await a
            if a.get('stdout'): say('stream', {'name': 'stdout', 'text': a['stdout']})
            if a.get('stderr'): say('stream', {'name': 'stderr', 'text': a['stderr']})
            if not a.get('success'): say('error', {'ename': 'Error', 'evalue': 'the computation failed', 'traceback': []})
            say('execute_reply', {'status': 'ok' if a.get('success') else 'error'}, 'shell'); say('status', {'execution_state': 'idle'})
        ws.on_message(lambda data: asyncio.ensure_future(reply(data)))
        ws.send('o')
    await target.route_web_socket(re.compile(r'^wss://sagecell\.sagemath\.org/sockjs/\d+/\w+/websocket$'), socket)
