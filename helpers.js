function findGameDragCoeff(targetRange) {
    function simulateGameDrag(dragCoeff, angleDeg) {
        const g = 9.81;
        const rho = 1.225;
        const AIR_DENSITY_MOD = 1.02;
        const v0 = 980;
        
        const angleRad = angleDeg * Math.PI / 180;

        let vx = v0 * Math.cos(angleRad); 
        let vy = v0 * Math.sin(angleRad);
        let vz = 0;

        let x = 0;
        let y = 0;
        let z = 0;

        const dt = 0.1;
        
        while (y >= 0) {

            const speed = Math.hypot(vx, vy, vz);

            const drag = dragCoeff * AIR_DENSITY_MOD * speed;

            vx += -drag * vx * dt;
            vy += (-g - drag * vy) * dt;
            vz += -drag * vz * dt;

            x += vx * dt;
            y += vy * dt;
            z += vz * dt;

            if (y < 0 && y > -100) {
                const prevY = y - vy * dt;
                const ratio = prevY / (prevY - y);
                x = x - vx * dt * (1 - ratio);
            }
        }
        return x;
    }

    let low = 0.000001;
    let high = 0.00001;
    
    let iterations = 0;

    let rangeAtLow = simulateGameDrag(low, 45);
    let rangeAtHigh = simulateGameDrag(high, 45);
    
    console.log(`При coeff=${low}: дальность=${(rangeAtLow/1000).toFixed(1)} км`);
    console.log(`При coeff=${high}: дальность=${(rangeAtHigh/1000).toFixed(1)} км`);
    
    while (rangeAtHigh > targetRange && high < 0.001) {
        high *= 2;
        rangeAtHigh = simulateGameDrag(high, 45);
        console.log(`Увеличиваем high до ${high.toFixed(8)}: дальность=${(rangeAtHigh/1000).toFixed(1)} км`);
    }
    while (high - low > 0.00000001 && iterations < 100) {
        const mid = (low + high) / 2;
        const range = simulateGameDrag(mid, 45);
        
        console.log(`Итерация ${iterations + 1}: coeff=${mid.toFixed(10)}, range=${(range/1000).toFixed(1)} км`);
        
        if (range > targetRange) {
            low = mid;
        } else {
            high = mid;
        }
        
        iterations++;
    }
    const finalCoeff = (low + high) / 2;
    return finalCoeff;
}