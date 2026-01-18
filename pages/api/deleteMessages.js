// pages/api/deleteMessages.js
import { Client } from 'discord.js-selfbot-v13';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const { token, dmId } = req.body;

  if (!token || !dmId) {
    return res.status(400).json({ error: 'Missing token or dmId' });
  }

  const client = new Client();

  try {
    await new Promise((resolve, reject) => {
      client.once('ready', async () => {
        try {
          const dmChannel = client.channels.cache.get(dmId);
          if (!dmChannel) {
            reject(new Error('DM channel not found'));
            return;
          }

          let lastMessageId = undefined;
          while (true) {
            const messages = await dmChannel.messages.fetch({ limit: 100, before: lastMessageId });
            if (messages.size === 0) break;

            for (const message of messages.values()) {
              if (message.author.id === client.user.id) {
                await message.delete();
              }
            }

            lastMessageId = messages.last().id;
          }

          resolve();
        } catch (error) {
          reject(error);
        } finally {
          client.destroy();
        }
      });

      client.login(token).catch((err) => {
        console.error('Login failed:', err);
        reject(err);
      });
    });

    res.status(200).json({ message: 'Messages deleted successfully' });
  } catch (error) {
    console.error('Error in API route:', error);
    res.status(500).json({ error: error.message });
  }
}