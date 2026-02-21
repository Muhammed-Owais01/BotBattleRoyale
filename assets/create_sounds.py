#!/usr/bin/env python3
"""
Create sound effects for the Bot Battle Royale game
Since we can't include copyrighted music, we'll generate simple synthesized sounds
"""
import pygame
import numpy as np
import wave
import struct

def generate_sine_wave(frequency, duration, sample_rate=22050, amplitude=0.3):
    """Generate a sine wave"""
    samples = int(sample_rate * duration)
    wave_data = []
    for i in range(samples):
        value = amplitude * np.sin(2 * np.pi * frequency * i / sample_rate)
        wave_data.append(value)
    return wave_data

def generate_noise(duration, sample_rate=22050, amplitude=0.2):
    """Generate white noise"""
    samples = int(sample_rate * duration)
    return [amplitude * (np.random.random() * 2 - 1) for _ in range(samples)]

def apply_envelope(wave_data, attack=0.1, decay=0.1, sustain=0.7, release=0.2):
    """Apply ADSR envelope to wave data"""
    total_samples = len(wave_data)
    attack_samples = int(total_samples * attack)
    decay_samples = int(total_samples * decay)
    release_samples = int(total_samples * release)
    sustain_samples = total_samples - attack_samples - decay_samples - release_samples
    
    enveloped = []
    for i, sample in enumerate(wave_data):
        if i < attack_samples:
            # Attack
            envelope = i / attack_samples
        elif i < attack_samples + decay_samples:
            # Decay
            envelope = 1.0 - (1.0 - sustain) * ((i - attack_samples) / decay_samples)
        elif i < attack_samples + decay_samples + sustain_samples:
            # Sustain
            envelope = sustain
        else:
            # Release
            envelope = sustain * (1.0 - (i - attack_samples - decay_samples - sustain_samples) / release_samples)
        
        enveloped.append(sample * envelope)
    
    return enveloped

def save_wav(filename, wave_data, sample_rate=22050):
    """Save wave data to a WAV file"""
    # Convert to 16-bit integers
    wave_data_int = [int(min(max(sample * 32767, -32768), 32767)) for sample in wave_data]
    
    with wave.open(filename, 'w') as wav_file:
        wav_file.setnchannels(1)  # Mono
        wav_file.setsampwidth(2)  # 16-bit
        wav_file.setframerate(sample_rate)
        
        # Pack data
        for sample in wave_data_int:
            wav_file.writeframes(struct.pack('h', sample))

def create_kill_sound():
    """Create a dramatic kill/elimination sound effect"""
    sample_rate = 22050
    
    # Combine multiple frequencies for a more impactful sound
    sound1 = generate_sine_wave(200, 0.3, sample_rate, 0.4)
    sound2 = generate_sine_wave(150, 0.3, sample_rate, 0.3)
    sound3 = generate_sine_wave(100, 0.3, sample_rate, 0.2)
    
    # Mix the sounds
    mixed = [s1 + s2 + s3 for s1, s2, s3 in zip(sound1, sound2, sound3)]
    
    # Apply envelope for impact
    enveloped = apply_envelope(mixed, attack=0.05, decay=0.2, sustain=0.3, release=0.45)
    
    save_wav("assets/kill_sound.wav", enveloped, sample_rate)
    print("✓ Kill sound created: assets/kill_sound.wav")

def create_push_sound():
    """Create a push/impact sound effect"""
    sample_rate = 22050
    
    # Sharp attack with noise for impact
    impact = generate_noise(0.05, sample_rate, 0.5)
    tone = generate_sine_wave(150, 0.2, sample_rate, 0.3)
    
    # Combine impact and tone
    sound = impact + tone
    
    # Apply sharp envelope
    enveloped = apply_envelope(sound, attack=0.02, decay=0.3, sustain=0.2, release=0.48)
    
    save_wav("assets/push_sound.wav", enveloped, sample_rate)
    print("✓ Push sound created: assets/push_sound.wav")

def create_background_music():
    """Create simple strategic background music (PUBG-style tension)"""
    sample_rate = 22050
    duration = 10  # 10 seconds loop
    
    # Create a tense, strategic atmosphere with low frequencies
    # Base drone
    bass = generate_sine_wave(55, duration, sample_rate, 0.15)  # A1 note
    
    # Add harmonics for richness
    harmonic1 = generate_sine_wave(110, duration, sample_rate, 0.10)  # A2
    harmonic2 = generate_sine_wave(82.5, duration, sample_rate, 0.08)  # E2
    
    # Add subtle pulse for tension
    pulse_freq = 1.5  # 1.5 Hz pulse
    pulse = [0.05 * np.sin(2 * np.pi * pulse_freq * i / sample_rate) for i in range(int(sample_rate * duration))]
    
    # Mix all components
    music = []
    for i in range(len(bass)):
        sample = bass[i] + harmonic1[i] + harmonic2[i]
        # Apply pulse modulation
        sample = sample * (1.0 + pulse[i])
        music.append(sample)
    
    # Apply gentle envelope to avoid clicks at loop point
    fade_duration = int(sample_rate * 0.5)
    for i in range(fade_duration):
        fade = i / fade_duration
        music[i] *= fade
        music[-(i+1)] *= fade
    
    save_wav("assets/background_music.wav", music, sample_rate)
    print("✓ Background music created: assets/background_music.wav (10s loop)")

def create_all_sounds():
    """Create all sound effects for the game"""
    print("Creating sound effects for Bot Battle Royale...")
    create_kill_sound()
    create_push_sound()
    create_background_music()
    print("\n✓ All sound effects created successfully!")

if __name__ == "__main__":
    create_all_sounds()
