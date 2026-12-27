FROM python:3.13-slim
RUN useradd --uid 1000 skybox && mkdir /data && chown skybox /data
WORKDIR /app
COPY app.py LICENSE ./
COPY web web
ENV BOARD_CONFIG=/data/config.json BOARD_LAN=1 PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
USER skybox
VOLUME /data
EXPOSE 8090
STOPSIGNAL SIGINT
HEALTHCHECK --interval=60s --timeout=5s --start-period=10s CMD ["python", "-c", "import urllib.request as u; u.urlopen('http://127.0.0.1:8090/shown', timeout=4)"]
CMD ["python", "app.py"]
