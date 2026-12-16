float flutter = sin(1.1*Seconds + .006*Cm.x+.012*Cm.y);
float gust = smoothstep(.12,.95,sin(.51*Seconds + .003*Cm.y));
return float3(1.7,.55,1.4)*flutter*gust*St.y*St.y;
