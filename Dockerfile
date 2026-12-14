FROM nginx:alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html sinif-netleri.html tools-nav.css transfer-layout.css /usr/share/nginx/html/
COPY jszip.min.js workbook.js sinif-netleri-engine.js sinif-netleri-sablon.js sinif-netleri-ui.js /usr/share/nginx/html/

EXPOSE 80
