FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=80 \
    PUBLIC_DIR=/app/public \
    DATA_DIR=/app/data

WORKDIR /app
COPY server/ /app/server/
COPY index.html sinif-netleri.html ogretmen-panosu.html login.html studio.css ogretmen-panosu.css /app/public/
COPY jszip.min.js workbook.js sinif-netleri-engine.js sinif-netleri-sablon.js sinif-netleri-ui.js ogretmen-panosu-engine.js ogretmen-panosu-ui.js oturum.js /app/public/

# Öğretmen panosunun ortak verisi burada tutulur. Coolify'da bu yola kalıcı depolama (volume) bağlanmalı;
# bağlanmazsa veri her dağıtımda sıfırlanır. Adlandırılmış volume ilk bağlanışta bu klasörün sahipliğini alır.
RUN mkdir -p /app/data && chown node:node /app/data

# Kök olmayan kullanıcı; Docker 20.10+ kapsayıcı içinde 80 portuna bağlanmaya izin verir.
USER node
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/server.js"]
