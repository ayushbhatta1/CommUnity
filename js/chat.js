// Chat state management
const chatState = {
    messages: [],
    currentUser: {
        name: 'Guest',
        avatar: '/assets/default-avatar.svg'
    }
};

// Ids of messages this browser sent, so only those are styled as our own
const SENT_IDS_KEY = 'community-sent-ids';
const MAX_SENT_IDS = 200;

function getSentIds() {
    try {
        const ids = JSON.parse(localStorage.getItem(SENT_IDS_KEY));
        return Array.isArray(ids) ? ids : [];
    } catch {
        return [];
    }
}

function rememberSentId(id) {
    const ids = getSentIds().filter(x => x !== id);
    ids.push(id);
    try {
        localStorage.setItem(SENT_IDS_KEY, JSON.stringify(ids.slice(-MAX_SENT_IDS)));
    } catch {
        // Storage full or disabled: the message just won't be styled as ours
    }
}

// Initialize chat
async function initChat() {
    const messageInput = document.getElementById('message-input');
    const sendButton = document.getElementById('send-message');

    sendButton?.addEventListener('click', handleSendMessage);
    messageInput?.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            handleSendMessage();
        }
    });

    await loadMessagesFromAPI();
}

// Load messages from API
async function loadMessagesFromAPI() {
    const chatMessages = document.getElementById('chat-messages');
    renderState(chatMessages, { type: 'loading', title: 'Loading messages…' });
    try {
        const response = await fetch('/api/messages');
        if (!response.ok) throw httpError(response);
        const data = await response.json();
        chatState.messages = data;
        displayMessages();
    } catch (error) {
        console.error('Error loading messages:', error);
        renderState(chatMessages, {
            type: 'error',
            title: 'Messages didn\'t load',
            message: messageForStatus(error.status, 'We couldn\'t load the chat. Check your connection and try again.'),
            actionLabel: 'Retry',
            onAction: loadMessagesFromAPI
        });
    }
}

// Handle sending a new message
async function handleSendMessage() {
    const messageInput = document.getElementById('message-input');
    const content = messageInput.value.trim();

    if (!content) return;

    try {
        const response = await fetch('/api/messages', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                userName: chatState.currentUser.name,
                content: content
            })
        });
        if (!response.ok) throw httpError(response);

        const newMessage = await response.json();
        rememberSentId(newMessage.id);
        chatState.messages.push(newMessage);
        displayMessages();

        messageInput.value = '';

        const chatMessages = document.getElementById('chat-messages');
        chatMessages.scrollTop = chatMessages.scrollHeight;
    } catch (error) {
        console.error('Error sending message:', error);
        showError(messageForStatus(error.status, 'Failed to send message. Please try again.'));
    }
}

// Display messages in the chat
function displayMessages() {
    const chatMessages = document.getElementById('chat-messages');
    if (!chatMessages) return;

    chatMessages.innerHTML = '';
    chatMessages.setAttribute('aria-busy', 'false');

    if (chatState.messages.length === 0) {
        renderState(chatMessages, {
            type: 'empty',
            title: 'No messages yet',
            message: 'Say hello to start the conversation.'
        });
        return;
    }

    const sentIds = new Set(getSentIds());
    chatState.messages.forEach(message => {
        const messageElement = document.createElement('div');
        messageElement.className = `message ${sentIds.has(message.id) ? 'own-message' : ''}`;

        const timestamp = new Date(message.timestamp).toLocaleTimeString();

        messageElement.innerHTML = `
            <div class="message-header">
                <span class="user-name">${escapeHTML(message.userName)}</span>
                <span class="timestamp">${timestamp}</span>
            </div>
            <div class="message-content">${escapeHTML(message.content)}</div>
        `;

        chatMessages.appendChild(messageElement);
    });

    chatMessages.scrollTop = chatMessages.scrollHeight;
}

// Initialize the chat when the DOM is loaded
document.addEventListener('DOMContentLoaded', initChat);
