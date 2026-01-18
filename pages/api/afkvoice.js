// pages/api/afkvoice.js
import { Client } from 'discord.js-selfbot-v13';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const { token, channelid } = req.body;

  if (!token || !channelid) {
    return res.status(400).json({ error: 'Missing token or channelid' });
  }

  const client = new Client();

  try {
    await new Promise((resolve, reject) => {
        client.once('ready', async () => {
            try {
                const voiceChannel = client.channels.cache.get(channelid);
                if (!voiceChannel) {
                    reject(new Error('Voice channel not found'));
                    return;
                }
                await voiceChannel.join();
                resolve();
            } catch (error) {
                reject(error);
            }
        });

        client.login(token).catch((err) => {
            console.error('Login failed:', err);
            reject(err);
        });
    });

    res.status(200).json({ message: 'Joined voice channel successfully' });
  } catch (error) {
    console.error('Error in API route:', error);
    res.status(500).json({ error: error.message });
  } finally {
    client.destroy();
  }
}