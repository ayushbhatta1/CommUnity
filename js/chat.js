document.addEventListener('DOMContentLoaded', async () => {
    const container = document.getElementById('chat-messages');
    const composer = document.getElementById('compose-message');
    const text = document.getElementById('message-input');
    const recipient = document.getElementById('message-recipient');
    const send = document.getElementById('send-message');
    const more = document.getElementById('older-messages');
    const refresh = document.getElementById('refresh-messages');
    let firstId;
    let session;
    function display(row) {
        const item = document.createElement('article');
        const own = row.sender === session.handle;
        item.className = own ? 'message own-message' : 'message';
        const heading = document.createElement('strong');
        heading.textContent = own ? 'To @' + row.recipient : 'From @' + row.sender;
        const content = document.createElement('p');
        content.textContent = row.content;
        item.append(heading,content);
        container.appendChild(item);
    }
    async function load(older = false) {
        refresh.disabled = true;
        more.disabled = true;
        try {
            const response = await fetch('/api/session');
            if (!response.ok) throw httpError(response);
            session = (await response.json()).member;
            document.querySelector('.create-post-btn').hidden = !session;
            composer.hidden = !session;
            refresh.hidden = !session;
            if (!session) {
                renderState(container, {type:'empty', title:'Sign in to see your inbox', message:'Messages are visible only to the sender and recipient.'});
                return;
            }
            document.getElementById('member-link').textContent = '@' + session.handle + ' · Account';
            const rows = await fetch('/api/messages?limit=20' + (older === true && firstId ? '&before=' + firstId : ''));
            if (!rows.ok) throw httpError(rows);
            const previous = older === true ? Array.from(container.children) : [];
            container.replaceChildren();
            const messages = await rows.json();
            messages.forEach(display);
            container.append(...previous);
            more.hidden = messages.length < 20;
            firstId = messages[0]?.id;
            if (!messages.length && !previous.length) renderState(container, {type:'empty',title:'Your inbox is empty',message:'Send a message using a member’s handle.'});
        } catch (error) {
            renderState(container, {type:'error',title:'Inbox unavailable',message:messageForStatus(error.status,'Please try again.'),actionLabel:'Retry',onAction:load});
        } finally { refresh.disabled = false; more.disabled = false; }
    }
    refresh.addEventListener('click', () => load());
    more.addEventListener('click', () => load(true));
    async function sendMessage() {
        if (send.disabled || !text.value.trim() || !recipient.value.trim()) return;
        send.disabled = true;
        try {
            const response = await fetch('/api/messages', {
                method:'POST',headers:{'Content-Type':'application/json'},
                body:JSON.stringify({recipient:recipient.value, content:text.value})
            });
            const row = await response.json();
            if (!response.ok) throw new Error(row.error || 'Message failed.');
            if (!container.querySelector('.message')) container.replaceChildren();
            display(row);
            text.value = '';
            text.focus();
        } catch (error) { showError(error.message); }
        finally { send.disabled = false; }
    }
    send.addEventListener('click', sendMessage);
    text.addEventListener('keydown', event => {
        if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) sendMessage();
    });
    await load();
});
