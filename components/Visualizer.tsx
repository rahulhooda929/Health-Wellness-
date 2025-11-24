import React, { useEffect, useRef } from 'react';

interface VisualizerProps {
  isActive: boolean;
  isSpeaking: boolean; // Model is speaking
  isListening: boolean; // User is speaking
}

const Visualizer: React.FC<VisualizerProps> = ({ isActive, isSpeaking, isListening }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number>(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let time = 0;

    const draw = () => {
      const width = canvas.width;
      const height = canvas.height;
      const centerX = width / 2;
      const centerY = height / 2;

      ctx.clearRect(0, 0, width, height);

      if (!isActive) {
        // Idle state: small gray pulsing dot
        ctx.beginPath();
        ctx.arc(centerX, centerY, 10 + Math.sin(time * 0.05) * 2, 0, Math.PI * 2);
        ctx.fillStyle = '#cbd5e1';
        ctx.fill();
      } else {
        // Active State
        
        // Color based on who is talking
        // Blue/Purple for AI, Green/Teal for User
        let color = '#a855f7'; // Default generic active
        let amplitude = 10;
        let speed = 0.1;

        if (isSpeaking) {
             color = '#8b5cf6'; // AI (Purple)
             amplitude = 30;
             speed = 0.2;
        } else if (isListening) {
             color = '#14b8a6'; // User (Teal)
             amplitude = 20;
             speed = 0.15;
        }

        // Draw multiple distinct blobs/waves
        for (let i = 0; i < 3; i++) {
           ctx.beginPath();
           const offset = (i * Math.PI) / 3;
           const currentAmp = amplitude * (1 - i * 0.2);
           const radius = 40 + currentAmp * Math.sin(time * speed + offset);
           
           ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
           ctx.fillStyle = color;
           ctx.globalAlpha = 0.3 - (i * 0.1);
           ctx.fill();
           ctx.globalAlpha = 1.0;
        }
        
        // Core
        ctx.beginPath();
        ctx.arc(centerX, centerY, 20, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      }

      time += 1;
      animationRef.current = requestAnimationFrame(draw);
    };

    draw();

    return () => {
      cancelAnimationFrame(animationRef.current);
    };
  }, [isActive, isSpeaking, isListening]);

  return (
    <canvas 
        ref={canvasRef} 
        width={300} 
        height={300} 
        className="w-full h-64 md:h-80 lg:h-96 rounded-full bg-slate-50 shadow-inner mb-6"
    />
  );
};

export default Visualizer;