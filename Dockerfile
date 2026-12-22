FROM node:20-alpine AS builder

WORKDIR /app
COPY package*.json ./
RUN npm ci

COPY . .
# Optional: API base baked into the bundle (docker-compose sets it for local use).
ARG VITE_API_BASE_URL
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
# Stripe publishable key (pk_test_/pk_live_, public by design). Empty = demo mode.
ARG VITE_STRIPE_PUBLISHABLE_KEY
ENV VITE_STRIPE_PUBLISHABLE_KEY=$VITE_STRIPE_PUBLISHABLE_KEY
# true shows the seeded test accounts on the login page (local / demo only).
ARG VITE_SHOW_DEMO_ACCOUNTS
ENV VITE_SHOW_DEMO_ACCOUNTS=$VITE_SHOW_DEMO_ACCOUNTS
# Legal notices (public, shown on the legal pages); empty = field hidden.
ARG VITE_LEGAL_FORM
ENV VITE_LEGAL_FORM=$VITE_LEGAL_FORM
ARG VITE_LEGAL_CAPITAL
ENV VITE_LEGAL_CAPITAL=$VITE_LEGAL_CAPITAL
ARG VITE_LEGAL_RCS
ENV VITE_LEGAL_RCS=$VITE_LEGAL_RCS
ARG VITE_LEGAL_VAT
ENV VITE_LEGAL_VAT=$VITE_LEGAL_VAT
ARG VITE_LEGAL_DIRECTOR
ENV VITE_LEGAL_DIRECTOR=$VITE_LEGAL_DIRECTOR
ARG VITE_LEGAL_HOST
ENV VITE_LEGAL_HOST=$VITE_LEGAL_HOST
ARG VITE_LEGAL_MEDIATOR
ENV VITE_LEGAL_MEDIATOR=$VITE_LEGAL_MEDIATOR
RUN npm run build

FROM nginx:alpine

# Security fixes published since the base image was built (the image
# scan blocks a release on a fixable critical vulnerability).
RUN apk upgrade --no-cache

# A template: the entrypoint injects the container's DNS resolver into it
# (opt-in through NGINX_ENTRYPOINT_LOCAL_RESOLVERS).
ENV NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 8080
