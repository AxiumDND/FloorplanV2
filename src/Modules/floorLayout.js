// Size a stage so percentage overlays map onto a contain-centered floor image.

export function containedRect(paneW, paneH, imgW, imgH) {
    const width = Number(paneW) || 0;
    const height = Number(paneH) || 0;
    const naturalW = Number(imgW) || 0;
    const naturalH = Number(imgH) || 0;

    if (width <= 0 || height <= 0) {
        return { left: 0, top: 0, width: 0, height: 0 };
    }
    if (naturalW <= 0 || naturalH <= 0) {
        return { left: 0, top: 0, width, height };
    }

    const scale = Math.min(width / naturalW, height / naturalH);
    const drawnW = naturalW * scale;
    const drawnH = naturalH * scale;
    return {
        left: (width - drawnW) / 2,
        top: (height - drawnH) / 2,
        width: drawnW,
        height: drawnH,
    };
}
