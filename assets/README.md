# Bot Battle Royale - Assets

This directory contains assets for the IEEE & ACM Bot Battle Royale competition.

## Files

### Logo (`logo.png`)
An attractive competition logo featuring:
- **BOT BATTLE ROYALE** title in gold
- **IEEE** and **ACM** collaboration branding
- Circuit board themed background
- Professional competition aesthetic

Generated using: `python assets/create_logo.py`

### Sound Effects

#### Background Music (`background_music.wav`)
- Strategic, tension-building background music
- Inspired by PUBG-style gameplay music
- Low-frequency drone with harmonic layers
- 10-second seamless loop
- Creates an intense, strategic atmosphere

#### Kill Sound (`kill_sound.wav`)
- Dramatic elimination sound effect
- Multi-layered frequency design
- 0.3 second duration
- Plays when a bot is eliminated

#### Push Sound (`push_sound.wav`)
- Impact sound effect for push actions
- Sharp attack with noise burst
- 0.25 second duration
- Plays when a bot pushes another bot

All sound effects generated using: `python assets/create_sounds.py`

## Integration

These assets are automatically loaded by the game:
- Logo displays on the intro screen
- Background music starts when the game countdown begins
- Sound effects play during combat actions (push, kill)

## Technical Details

### Logo
- Resolution: 800x600 pixels
- Format: PNG
- Theme: Dark tech with gradient effects
- Shows IEEE × ACM collaboration

### Audio
- Format: WAV (uncompressed)
- Sample Rate: 22050 Hz
- Channels: Mono
- Bit Depth: 16-bit
- Synthesized using numpy and pygame

## Generation Scripts

### `create_logo.py`
Generates the competition logo using pygame's drawing functions. Creates a professional-looking logo with circuit board aesthetics and clear IEEE × ACM branding.

### `create_sounds.py`
Generates all sound effects using synthesized audio. Creates:
- Sine wave based tones for musical elements
- White noise for impact effects
- ADSR envelope shaping for natural sound decay
- Harmonic layering for richness

## Usage in Game

The game (`main.py`) automatically:
1. Loads the logo in `Game.__init__()` via `load_logo()`
2. Loads sounds in `Game.__init__()` via `load_sounds()`
3. Displays logo on intro screen
4. Starts background music when game begins
5. Plays sound effects during combat

## Customization

To customize the assets:
1. Edit `create_logo.py` to change logo appearance
2. Edit `create_sounds.py` to adjust sound characteristics
3. Run the scripts to regenerate assets
4. Game will automatically use the new assets

## Credits

All assets generated programmatically for the IEEE & ACM Bot Battle Royale competition.
